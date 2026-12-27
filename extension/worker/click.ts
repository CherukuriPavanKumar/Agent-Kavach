// The click tool: finds the item, asks you if the rules say so, clicks once, and says whether anything changed.
import { refuse, type RefusalCode } from "../../shared/refusals.ts";
import type { ClickTarget } from "../content-messages.ts";
import { askUser } from "./approvals.ts";
import { decideClick } from "./click-rules.ts";
import { lastFill } from "./fill.ts";
import { isKavachLogin } from "./fill-rules.ts";
import { findItem, type ItemRef } from "./items.ts";
import type { Done } from "./record.ts";
import { askContent, kavachTab, readFrames, waitUntilSettled } from "./tab.ts";
import type { Vault } from "./vault.ts";

export async function click(id: number, vault: Vault, signal: AbortSignal): Promise<Done> {
  const tab = await kavachTab();
  if (!tab) return { result: refuse("no_page"), site: null };
  const item = await findItem(id);
  if (!item) return { result: refuse("stale_id"), site: null };

  // A sandboxed frame has no site of its own, so it counts as part of the page that shows it.
  const site = item.frameOrigin === "null" ? new URL(tab.url!).origin : item.frameOrigin;
  const no = (code: RefusalCode, approval?: Done["approval"]): Done => ({ result: refuse(code), site, approval });
  if (item.type !== "link" && item.type !== "button") return no("wrong_kind");

  const target = await describe(item);
  if (!target || target.label !== item.label || target.kind !== item.type) return no("stale_id");
  if (target.disabled) return no("wrong_kind");

  let approval: Done["approval"];
  const decision = decideClick({
    ...target,
    kavachLogin: isKavachLogin({ ...target, documentId: item.documentId }, await lastFill()),
  });
  if (decision.ask) {
    const answer = await askUser({ kind: "click", site, label: target.label || target.words, why: decision.why }, signal);
    if (answer === "cancelled") return no("cancelled");
    if (answer !== "yes") return no(answer === "no" ? "declined" : "no_answer", answer);
    approval = answer;
  }

  const before = await look();
  if (signal.aborted) return no("cancelled", approval);
  if ((await vault.state()) !== "unlocked") return no("locked", approval);
  // The page's script compares everything once more, right before it clicks.
  const clicked = await askContent<boolean>(item.documentId, { do: "click", localId: item.localId, expected: target })
    .catch(() => false);
  if (!clicked) return no("stale_id", approval);

  await waitUntilSettled(item.documentId);
  const stillLoading = (await kavachTab())?.status === "loading";
  const changed = stillLoading || (await look()) !== before;
  // The browser shows its reason in a small bubble, which isn't part of the page, so the agent can't read it.
  if (!changed && target.invalidForm) return no("invalid_form", approval);
  return { result: { ok: true, tool: "click", changed }, site, approval };
}

/** Null if the page it was on has been left. */
function describe(item: ItemRef): Promise<ClickTarget | null> {
  return askContent<ClickTarget | null>(item.documentId, { do: "describe_click", localId: item.localId }).catch(() => null);
}

/** Everything that can be seen in the tab, to compare before and after. A page that loads again counts as changed. */
async function look(): Promise<string> {
  const frames = (await readFrames()) ?? [];
  return JSON.stringify(frames.sort((a, b) => a.path.join().localeCompare(b.path.join())));
}
