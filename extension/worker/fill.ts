// The fill tool. Checks every field before it types in any. Passwords come out of the vault one at a time,
// go straight to the one checked document, and are kept nowhere.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse, type RefusalCode } from "../../shared/refusals.ts";
import type { FieldAnswer, FieldTarget } from "../content-messages.ts";
import { movingText } from "./border-rules.ts";
import { askAtBorder } from "./cross.ts";
import { checkLabelFill, checkVaultFill, parseValue, type LastFill, type LoginPart } from "./fill-rules.ts";
import { findItem, isStillCalled, siteOf, type ItemRef } from "./items.ts";
import { knownLabel, maskOptions, noteFilledCode, noteFilledLogin, noteWritten } from "./outgoing.ts";
import type { Spot } from "./pass-rules.ts";
import type { Done, Typed } from "./record.ts";
import { sessionStore } from "./store.ts";
import { askContent, ifGone, kavachSite } from "./tab.ts";
import { codeAt, periodAt } from "./totp.ts";
import { allow, ask, wasApproved, whyStopped, type Turn } from "./turn.ts";
import type { LoginInfo, Vault } from "./vault.ts";

type FillRequest = Extract<ToolRequest, { tool: "fill" }>;
type Value = FillRequest["fields"][number]["value"];

/** One of your values that you allowed on one site. If you change the value, the yes no longer counts. */
type Approved = { label: string; value: string; site: string };

const LAST_FILL = "lastFill"; // in sessionStore
const APPROVED = "approvedDetails"; // in sessionStore, so locking the vault forgets them

/** What will be typed. A login stays closed until the moment it is needed. */
type Source =
  | { value: string | boolean | number; isPrivate: boolean; label?: string; askFirst?: Approved }
  | { login: LoginInfo; part: LoginPart };
type Planned = { item: ItemRef; field: FieldTarget; source: Source };

export async function fill(request: FillRequest, turn: Turn): Promise<Done> {
  const { vault } = turn;
  const pageSite = await kavachSite();
  if (!pageSite) return { result: refuse("no_page"), site: null };
  let site = pageSite;
  const no = (code: RefusalCode): Done => ({ result: refuse(code), site });

  const fields: { item: ItemRef; value: Value }[] = [];
  for (const { id, value } of request.fields) {
    const item = await findItem(id);
    if (!item) return no("stale_id");
    site = siteOf(item, pageSite);
    fields.push({ item, value });
  }
  const outside = await allow({ sites: [pageSite, ...fields.map(({ item }) => siteOf(item, pageSite))] }, turn);
  if (outside) return no(outside);

  const plans: Planned[] = [];
  for (const { item, value } of fields) {
    const plan = await planField(item, value, turn);
    if (typeof plan === "string") return no(plan);
    plans.push(plan);
  }
  const problem = await askForValues(plans, turn);
  if (problem) return no(problem);

  const typed: Planned[] = [];
  const done = (result: ToolResult): Done => {
    const [login] = loginsIn(typed);
    const details = labelsIn(typed);
    const facts = typed.flatMap(factsOf);
    return { result, site, login, details: details.length > 0 ? details : undefined, typed: facts.length > 0 ? facts : undefined, did: typed.length > 0 };
  };
  for (const plan of plans) {
    const stopped = await whyStopped(turn);
    if (stopped) return done(refuse(stopped));
    // The page may react to the first field by changing the next. Then the rest is not typed.
    const problem = await typeInto(plan, turn);
    if (problem !== "stale_id") typed.push(plan); // if it was interrupted, it may have been typed
    if (problem) return done(refuse(problem));
    await noteTyped(plan);
  }
  return done({ ok: true, tool: "fill", filled: plans.length, approved: wasApproved(turn) });
}

/** Asks you about text that may be from another site, then about logins and details that aren't in the pass, and then about other values. */
async function askForValues(plans: Planned[], turn: Turn): Promise<RefusalCode | null> {
  const before = turn.asked.length;
  const texts = plans.flatMap(({ field, source }) => {
    const { frameOrigin, sendsTo } = field;
    return "value" in source && typeof source.value === "string" && !source.label
      ? [{ shown: [source.value], moving: movingText(source.value), to: [frameOrigin, ...sendsTo] }] : [];
  });
  const problem = (await askAtBorder(texts, turn)) ?? (await allow({ logins: loginsIn(plans), spots: spotsIn(plans) }, turn)) ?? (await askForNewSite(plans, turn));
  if (problem || turn.asked.length === before) return problem;

  // The page had time to change meanwhile, and then none of it should be typed.
  for (const { item, field } of plans) {
    const now = await describe(item, "");
    if (JSON.stringify(now?.field) !== JSON.stringify(field)) return "stale_id";
  }
  return null;
}

/** Asks you once about all values that are new to this site. */
async function askForNewSite(plans: Planned[], turn: Turn): Promise<RefusalCode | null> {
  const questions = plans.flatMap(({ source }) => ("askFirst" in source && source.askFirst ? [source.askFirst] : []));
  if (questions.length === 0) return null;
  // Each value is shown once, even if it goes into two fields.
  const values = [...new Map(questions.map(({ label, value }) => [label, { label, value }])).values()];
  const problem = (await ask({ kind: "details", site: questions[0]!.site, values }, turn)) ?? (await whyStopped(turn));
  if (!problem) await sessionStore.set(APPROVED, [...(await approved()), ...questions]);
  return problem;
}

/** What the receipt says about it. Nothing for a text of the agent itself. */
function factsOf({ field: { frameOrigin: site }, source }: Planned): Typed[] {
  if ("login" in source) return [{ login: source.login.name, part: source.part, site }];
  return source.label ? [{ label: source.label, site }] : [];
}

function loginsIn(plans: Planned[]): string[] {
  return plans.flatMap(({ source }) => ("login" in source ? [source.login.name] : []));
}

function labelsIn(plans: Pick<Planned, "source">[]): string[] {
  return plans.flatMap(({ source }) => ("label" in source && source.label ? [source.label] : []));
}

/** Your details, each with the site it would be typed on. */
function spotsIn(plans: Planned[]): Spot[] {
  return plans.flatMap(({ field, source }) => labelsIn([{ source }]).filter(isDetail).map((label) => ({ label, site: field.frameOrigin })));
}

/** Whether a label stands for one of your saved details, and not for something found on a page. */
function isDetail(label: string): boolean {
  return label.startsWith("MY_");
}

/** The last login that was typed, to recognise the click that sends it. */
export async function lastFill(): Promise<LastFill | null> {
  return ((await sessionStore.get(LAST_FILL)) as LastFill | undefined) ?? null;
}

async function planField(item: ItemRef, value: Value, turn: Turn): Promise<Planned | RefusalCode> {
  if (item.type === "link" || item.type === "button" || item.type === "section") return "wrong_kind";
  const answer = await describe(item, typeof value === "string" ? value : "");
  if (!answer || answer.field.type !== item.type || !(await isStillCalled(item, answer.label))) return "stale_id";
  const source = await chooseSource(answer, value, turn);
  return typeof source === "string" ? source : { item, field: answer.field, source };
}

/** Null if the page it was on has been left. */
function describe({ documentId, localId }: ItemRef, text: string): Promise<FieldAnswer | null> {
  return askContent<FieldAnswer | null>(documentId, { do: "describe_field", localId, text }).catch(ifGone(null));
}

async function chooseSource({ field, takesText }: FieldAnswer, value: Value, { vault, pass }: Turn): Promise<Source | RefusalCode> {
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
      if (!login || (wanted.part === "code" && !login.codeDigits)) return "unknown_secret";
      return checkVaultFill(wanted.part, login.sites, field, login.codeDigits) ?? { login, part: wanted.part };
    }
    case "label": {
      if (wanted.label.startsWith("YOU_TYPED_")) return "not_kept"; // there is only a fingerprint of it
      const known = await knownLabel(wanted.label, field.frameOrigin, vault);
      if (!known) return "unknown_secret";
      const { value } = known;
      const problem = checkLabelFill(known.seenOn, field);
      const { label } = wanted;
      if (problem && problem !== "new_site") return problem;
      // In a pass, a detail is allowed on all its sites. One that isn't in it yet is asked for later.
      if (!problem || (isDetail(label) && (await pass.current()))) return { value, isPrivate: true, label };
      const site = field.frameOrigin;
      const flows = (await pass.current())?.flows ?? [];
      if (flows.some(({ from, to }) => to === site && known.seenOn.includes(from))) return { value, isPrivate: true, label };
      const saidYes = (await approved()).some((one) => one.label === label && one.value === value && one.site === site);
      return { value, isPrivate: true, label, askFirst: saidYes ? undefined : { label, value, site } };
    }
  }
}

async function approved(): Promise<Approved[]> {
  return ((await sessionStore.get(APPROVED)) as Approved[] | undefined) ?? [];
}

/** Gives the reason if it wasn't typed. */
async function typeInto({ item, field, source }: Planned, turn: Turn): Promise<RefusalCode | null> {
  const { vault, border } = turn;
  let value;
  if ("login" in source) {
    // Before typing, so that the password is masked from the first moment it is on the page.
    if (source.part === "password") await noteFilledLogin(source.login.id, vault);
    await border.markPrivate(field.frameOrigin);
    value = source.part === "code" ? await currentCode(source.login.id, vault) : (await vault.openLogin(source.login.id))[source.part];
  } else {
    value = source.value;
    if (typeof value === "string" && !source.label) await noteWritten(value, turn);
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

/** Notes it before it is typed, so that it is masked like a password. */
async function currentCode(id: string, vault: Vault): Promise<string> {
  const key = (await vault.openLogin(id)).code!;
  const period = periodAt(key, Date.now());
  await noteFilledCode(id, period, vault);
  return codeAt(key, period);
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
