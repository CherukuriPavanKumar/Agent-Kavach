// The fill tool. Checks every field before it types in any. Passwords come out of the vault one at a time,
// go straight to the one checked document, and are kept nowhere.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse, type RefusalCode } from "../../shared/refusals.ts";
import type { FieldAnswer, FieldTarget } from "../content-messages.ts";
import { askUser } from "./approvals.ts";
import { checkLabelFill, checkVaultFill, parseValue, type LastFill } from "./fill-rules.ts";
import { findItem, type ItemRef } from "./items.ts";
import { knownLabel, maskOptions, noteFilledLogin } from "./outgoing.ts";
import type { Done } from "./record.ts";
import { sessionStore } from "./store.ts";
import { askContent, ifGone, kavachSite } from "./tab.ts";
import type { LoginInfo, Vault } from "./vault.ts";

type FillRequest = Extract<ToolRequest, { tool: "fill" }>;
type Value = FillRequest["fields"][number]["value"];

/** One of your values that you allowed on one site. If you change the value, the yes no longer counts. */
type Approved = { label: string; value: string; site: string };

const LAST_FILL = "lastFill"; // in sessionStore
const APPROVED = "approvedDetails"; // in sessionStore, so locking the vault forgets them

/** What will be typed. A login stays closed until the moment it is needed. */
type Source =
  | { value: string | boolean | number; isPrivate: boolean; askFirst?: Approved }
  | { login: LoginInfo; part: "username" | "password" };
type Planned = { item: ItemRef; field: FieldTarget; source: Source };

export async function fill(request: FillRequest, vault: Vault, signal: AbortSignal): Promise<Done> {
  const pageSite = await kavachSite();
  if (!pageSite) return { result: refuse("no_page"), site: null };
  let site = pageSite;

  const plans: Planned[] = [];
  for (const { id, value } of request.fields) {
    const item = await findItem(id);
    if (item && item.frameOrigin !== "null") site = item.frameOrigin;
    const plan = item ? await planField(item, value, vault) : "stale_id";
    if (typeof plan === "string") return { result: refuse(plan), site };
    plans.push(plan);
  }

  const { approval, problem } = await askForDetails(plans, vault, signal);
  if (problem) return { result: refuse(problem), site, approval };

  const login = plans.flatMap(({ source }) => ("login" in source ? [source.login.name] : []))[0];
  const done = (result: ToolResult): Done => ({ result, site, approval, login });
  for (const plan of plans) {
    if (signal.aborted) return done(refuse("cancelled"));
    if ((await vault.state()) !== "unlocked") return done(refuse("locked"));
    // The page may react to the first field by changing the next. Then the rest is not typed.
    const problem = await typeInto(plan, vault);
    if (problem) return done(refuse(problem));
    await noteTyped(plan);
  }
  return done({ ok: true, tool: "fill", filled: plans.length, approved: approval === "yes" || undefined });
}

/** Asks you once about all values that are new to this site. Does nothing if there are none. */
async function askForDetails(
  plans: Planned[], vault: Vault, signal: AbortSignal,
): Promise<{ approval?: Done["approval"]; problem?: RefusalCode }> {
  const questions = plans.flatMap(({ source }) => ("askFirst" in source && source.askFirst ? [source.askFirst] : []));
  if (questions.length === 0) return {};
  // Each value is shown once, even if it goes into two fields.
  const values = [...new Map(questions.map(({ label, value }) => [label, { label, value }])).values()];
  const answer = await askUser({ kind: "details", site: questions[0]!.site, values }, signal);
  if (answer === "cancelled") return { problem: "cancelled" };
  if (answer !== "yes") return { approval: answer, problem: answer === "no" ? "declined" : "no_answer" };
  if ((await vault.state()) !== "unlocked") return { approval: answer, problem: "locked" };
  await sessionStore.set(APPROVED, [...(await approved()), ...questions]);

  // The page had time to change meanwhile, and then none of it should be typed.
  for (const { item, field } of plans) {
    const now = await describe(item, "");
    if (JSON.stringify(now?.field) !== JSON.stringify(field)) return { approval: answer, problem: "stale_id" };
  }
  return { approval: answer };
}

/** The last login that was typed, to recognise the click that sends it. */
export async function lastFill(): Promise<LastFill | null> {
  return ((await sessionStore.get(LAST_FILL)) as LastFill | undefined) ?? null;
}

async function planField(item: ItemRef, value: Value, vault: Vault): Promise<Planned | RefusalCode> {
  if (item.type === "link" || item.type === "button") return "wrong_kind";
  const answer = await describe(item, typeof value === "string" ? value : "");
  if (!answer || answer.field.type !== item.type || answer.label !== item.label) return "stale_id";
  const source = await chooseSource(answer, value, vault);
  return typeof source === "string" ? source : { item, field: answer.field, source };
}

/** Null if the page it was on has been left. */
function describe({ documentId, localId }: ItemRef, text: string): Promise<FieldAnswer | null> {
  return askContent<FieldAnswer | null>(documentId, { do: "describe_field", localId, text }).catch(ifGone(null));
}

async function chooseSource({ field, takesText }: FieldAnswer, value: Value, vault: Vault): Promise<Source | RefusalCode> {
  if (field.type === "checkbox") {
    const fits = typeof value === "boolean" && (value || field.inputType !== "radio"); // a radio can't be turned off
    return fits && field.editable ? { value, isPrivate: false } : "wrong_kind";
  }
  if (typeof value === "boolean") return "wrong_kind";
  if (field.type === "choice") {
    // The agent has only seen the masked options, so they are masked again to find the one it means.
    const position = (await maskOptions(field.options, field.frameOrigin, vault)).indexOf(value);
    return position !== -1 && field.editable ? { value: position, isPrivate: false } : "wrong_kind";
  }

  const wanted = parseValue(value);
  switch (wanted.kind) {
    case "bad":
      return "bad_value";
    case "text":
      return field.editable && field.visible && takesText ? { value: wanted.text, isPrivate: false } : "wrong_kind";
    case "vault": {
      const login = (await vault.logins()).find(({ name }) => name === wanted.name);
      if (!login) return "unknown_secret";
      return checkVaultFill(wanted.part, login.sites, field) ?? { login, part: wanted.part };
    }
    case "label": {
      const known = await knownLabel(wanted.label, field.frameOrigin, vault);
      if (!known) return "unknown_secret";
      const { value } = known;
      const problem = checkLabelFill(known.seenOn, field);
      if (problem !== "new_site") return problem ?? { value, isPrivate: true };
      const { label } = wanted;
      const site = field.frameOrigin;
      const saidYes = (await approved()).some((one) => one.label === label && one.value === value && one.site === site);
      return { value, isPrivate: true, askFirst: saidYes ? undefined : { label, value, site } };
    }
  }
}

async function approved(): Promise<Approved[]> {
  return ((await sessionStore.get(APPROVED)) as Approved[] | undefined) ?? [];
}

/** Gives the reason if it wasn't typed. */
async function typeInto({ item, field, source }: Planned, vault: Vault): Promise<RefusalCode | null> {
  let value;
  if ("login" in source) {
    // Before typing, so that the password is masked from the first moment it is on the page.
    if (source.part === "password") await noteFilledLogin(source.login.id, vault);
    value = (await vault.openLogin(source.login.id))[source.part];
  } else {
    value = source.value;
  }
  const isPrivate = "login" in source || source.isPrivate;
  const { documentId, localId } = item;
  try {
    const typed = await askContent<boolean>(documentId, { do: "fill", localId, value, expected: field, isPrivate })
      .catch(ifGone(false));
    return typed ? null : "stale_id";
  } catch {
    return "interrupted"; // the page got stuck, perhaps because of what was typed
  }
}

/** Keeps track of which fields of a form hold what Kavach typed from a login, and nothing else. */
async function noteTyped({ item, field, source }: Planned): Promise<void> {
  const { documentId, localId } = item;
  const last = await lastFill();
  const sameForm = last?.documentId === documentId && last.formId === field.formId;
  if ("login" in source) {
    if (field.formId === null) return;
    const { id: loginId, sites } = source.login;
    const before = sameForm && last.loginId === loginId ? last : { fields: [], parts: [] };
    const fields = [...before.fields, localId];
    const parts = [...new Set([...before.parts, source.part])];
    await sessionStore.set(LAST_FILL, { documentId, formId: field.formId, loginId, sites, fields, parts } satisfies LastFill);
  } else if (sameForm) {
    await sessionStore.set(LAST_FILL, { ...last, fields: last.fields.filter((one) => one !== localId) });
  }
}
