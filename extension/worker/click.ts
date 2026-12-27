// The click tool, and the part of it that pressing Enter shares.
import { refuse, type RefusalCode } from "../../shared/refusals.ts";
import type { ClickTarget } from "../content-messages.ts";
import { askUser } from "./approvals.ts";
import { decideClick } from "./click-rules.ts";
import { lastFill } from "./fill.ts";
import { isKavachLogin } from "./fill-rules.ts";
import { findItem, type ItemRef } from "./items.ts";
import type { Done } from "./record.ts";
import { askContent, ifGone, kavachSite, lookAtPage, waitUntilSettled } from "./tab.ts";
import { kavachTab, whileClicking } from "./tabs.ts";
import type { Vault } from "./vault.ts";

export async function click(id: number, vault: Vault, signal: AbortSignal): Promise<Done> {
  const pageSite = await kavachSite();
  if (!pageSite) return { result: refuse("no_page"), site: null };
  const item = await findItem(id);
  if (!item) return { result: refuse("stale_id"), site: null };

  const no = (code: RefusalCode): Done => ({ result: refuse(code), site: siteOf(item, pageSite) });
  if (item.type !== "link" && item.type !== "button") return no("wrong_kind");
  const target = await describe(item);
  if (!target || target.label !== item.label || target.kind !== item.type) return no("stale_id");
  return act("click", item, target, pageSite, vault, signal);
}

/** A sandboxed frame has no site of its own, so it counts as part of the page that shows it. */
export function siteOf(item: ItemRef, pageSite: string): string {
  return item.frameOrigin === "null" ? pageSite : item.frameOrigin;
}

/** Asks you if the rules say so, clicks or presses Enter once, and waits to see whether anything changed. */
export async function act(
  tool: "click" | "press_enter", item: ItemRef, target: ClickTarget, pageSite: string, vault: Vault, signal: AbortSignal,
): Promise<Done> {
  const site = siteOf(item, pageSite);
  const no = (code: RefusalCode, approval?: Done["approval"]): Done => ({ result: refuse(code), site, approval });
  if (target.disabled) return no("wrong_kind");

  let approval: Done["approval"];
  const decision = decideClick({
    ...target,
    kavachLogin: isKavachLogin({ ...target, documentId: item.documentId }, await lastFill()),
  });
  if (decision.ask) {
    const sendsTo = target.submitsTo === site ? null : target.submitsTo;
    const label = target.label || target.words;
    const inSandbox = item.frameOrigin === "null";
    const answer = await askUser({ kind: "click", by: tool, site, inSandbox, sendsTo, label, why: decision.why }, signal);
    if (answer === "cancelled") return no("cancelled");
    if (answer !== "yes") return no(answer === "no" ? "declined" : "no_answer", answer);
    approval = answer;
  }

  const before = await lookAtPage();
  if (signal.aborted) return no("cancelled", approval);
  if ((await vault.state()) !== "unlocked") return no("locked", approval);
  // The page's script compares everything once more, right before it acts.
  const { result: done, newTab } = await whileClicking(async () => {
    const message = { do: tool, localId: item.localId, expected: target };
    const done = await askContent<boolean>(item.documentId, message).catch(ifGone(false));
    if (done) await waitUntilSettled(item.documentId);
    return done;
  });
  if (!done) return no("stale_id", approval);

  const stillLoading = (await kavachTab())?.status === "loading";
  // A page that doesn't answer now shows a message box, most likely because of this click.
  const changed = stillLoading || (await lookAtPage().catch(() => "stuck")) !== before;
  // The browser shows its reason in a small bubble, which isn't part of the page, so the agent can't read it.
  if (!changed && target.invalidForm) return no("invalid_form", approval);
  const approved = approval === "yes" || undefined;
  return { result: { ok: true, tool, changed, approved, newTab }, site, approval };
}

/** Null if the page it was on has been left. */
function describe(item: ItemRef): Promise<ClickTarget | null> {
  return askContent<ClickTarget | null>(item.documentId, { do: "describe_click", localId: item.localId })
    .catch(ifGone(null));
}
