// The click tool, and the part of it that pressing Enter shares.
import type { ToolResult } from "../../shared/messages.ts";
import { expectedTexts, refuse, type RefusalCode } from "../../shared/refusals.ts";
import type { ClickTarget } from "../content-messages.ts";
import { decideClick } from "./click-rules.ts";
import { askAboutLink } from "./cross.ts";
import { lastFill } from "./fill.ts";
import { isKavachLogin } from "./fill-rules.ts";
import { findItem, idsOf, isStillCalled, siteOf, type ItemRef } from "./items.ts";
import { expectLoad } from "./load-problem.ts";
import { notOpened } from "./navigate.ts";
import { clickInPass, decideInPass, type PassDecision } from "./pass-rules.ts";
import type { Done } from "./record.ts";
import { askContent, ifGone, kavachSite, lookAtPage, waitUntilSettled, whyNotLoaded } from "./tab.ts";
import { kavachTab, useTab, whileClicking } from "./tabs.ts";
import { allow, allowForms, ask, wasApproved, whyStopped, type Turn } from "./turn.ts";

export async function click(id: number, turn: Turn): Promise<Done> {
  const pageSite = await kavachSite();
  if (!pageSite) return { result: refuse("no_page"), site: null };
  const item = await findItem(id);
  if (!item) return { result: refuse("stale_id"), site: null };

  const no = (code: RefusalCode): Done => ({ result: refuse(code), site: siteOf(item, pageSite) });
  if (item.type !== "link" && item.type !== "button") return no("wrong_kind");
  const problem = await allow({ sites: [pageSite, siteOf(item, pageSite)] }, turn);
  if (problem) return no(problem);
  const target = await describe(item);
  if (!target || target.kind !== item.type || !(await isStillCalled(item, target.label))) return no("stale_id");
  return act("click", item, target, pageSite, turn);
}

/** Asks you if the rules say so, clicks or presses Enter once, and waits to see whether anything changed. */
export async function act(
  tool: "click" | "press_enter", item: ItemRef, target: ClickTarget, pageSite: string, turn: Turn,
): Promise<Done> {
  const site = siteOf(item, pageSite);
  const button = target.label || target.words;
  const no = (code: RefusalCode): Done => ({ result: refuse(code), site, button });
  if (target.disabled) return no("wrong_kind");
  const atBorder = target.link && (await askAboutLink(target.link, item.frameOrigin, turn));
  if (atBorder) return no(atBorder);

  const first = decideClick({
    ...target,
    kavachLogin: isKavachLogin({ ...target, documentId: item.documentId }, await lastFill()),
  });
  const pass = await turn.pass.current();
  const facts = clickInPass(target, { site: item.frameOrigin, inFrame: item.inFrame });
  const decision: PassDecision = pass ? decideInPass(first, facts, pass) : first;
  if (decision.ask) {
    const sendsTo = facts.submitsTo === site ? null : facts.submitsTo;
    const inSandbox = item.frameOrigin === "null";
    const canAllow = "ordinary" in decision;
    let problem = await ask({ kind: "click", by: tool, site, inSandbox, sendsTo, label: button, why: decision.why, canAllow }, turn);
    if (!problem && turn.asked.at(-1)?.answer === "yes_for_pass") problem = await allowForms(turn);
    if (problem) return no(problem);
  }

  const before = await lookAtPage();
  const stopped = await whyStopped(turn);
  if (stopped) return no(stopped);
  const started = Date.now();
  const tabId = (await kavachTab())?.id;
  expectLoad(tabId);
  // The page's script compares everything once more, right before it acts.
  const { result: done, opened, newTab } = await whileClicking(async () => {
    const message = { do: tool, localId: item.localId, expected: target };
    const done = await askContent<boolean>(item.documentId, message).catch(ifGone(false));
    if (done) await waitUntilSettled(item.documentId);
    return done;
  });
  if (!done) return no("stale_id");

  const sent = { site, button, did: true, unasked: decision.ask ? undefined : decision.unasked };
  const failed = await whyNotLoaded(started, opened ?? tabId);
  if (failed) {
    if (newTab) await useTab(newTab.from); // the page it came from is still there
    return { result: await notOpened(failed, turn), ...sent };
  }
  const siteNow = await kavachSite();
  const stillLoading = (await kavachTab())?.status === "loading";
  // A page that doesn't answer now shows a message box, most likely because of this click.
  const changed = stillLoading || (await lookAtPage().catch(() => "stuck")) !== before;
  // The browser shows its reason in a small bubble, which isn't part of the page, so the agent can't read it.
  // The page's script could still have sent the form, so the log keeps that nobody was asked.
  if (!changed && target.invalidForm) return { result: await wrongFields(item.documentId, target), ...sent };
  const approved = wasApproved(turn);
  return { result: { ok: true, tool, changed, approved, newTab }, ...sent, reached: siteNow ? [siteNow] : undefined };
}

/** Says which fields the browser didn't accept, by the numbers the agent knows, and what they must be. Never what is in them. */
async function wrongFields(documentId: string, { invalidFields }: ClickTarget): Promise<ToolResult> {
  const ids = await idsOf(documentId, invalidFields.map(({ localId }) => localId));
  return { ...refuse("invalid_form"), fields: invalidFields.map(({ expects }, i) => ({ id: ids[i], expects: expectedTexts[expects] })) };
}

/** Null if the page it was on has been left. */
function describe(item: ItemRef): Promise<ClickTarget | null> {
  return askContent<ClickTarget | null>(item.documentId, { do: "describe_click", localId: item.localId })
    .catch(ifGone(null));
}
