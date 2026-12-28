// The hand_over tool: asks you to do something yourself, such as a puzzle or a passkey, and waits until you are done.
// Of the tab, only its address is used, and only to show it to you. What you type is noticed in your-typing.ts, to hide it.
import type { ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import type { YourTurn } from "./handoff.ts";
import { noteFilledLogin } from "./outgoing.ts";
import { asClaim } from "./pass-terms.ts";
import type { Done } from "./record.ts";
import { kavachSite } from "./tab.ts";
import { heldTabs, isKavachTab, kavachTab } from "./tabs.ts";
import { allow, whyStopped, type Turn } from "./turn.ts";
import type { Vault } from "./vault.ts";
import { isWindowOpen, showWindow } from "./window.ts";
import { allNoted, stopWatching, watchTyping } from "./your-typing.ts";

const WINDOW_HEIGHT = 540;

/** Where you are while it is your turn. "hasLogin" says whether one of your logins is for this site. */
export type Place = { site: string | null; hasLogin: boolean };

let shown: string | null = null; // the turn that this worker has opened a window for

export async function handOver(reason: string, turn: Turn): Promise<Done> {
  const { handoff } = turn;
  const site = await kavachSite();
  const before = await handoff.current();
  if (before) return { result: await waitForYou(before, true, turn), site };

  const outcome = await handoff.takeOutcome(); // you may have been done between two calls
  if (outcome) return { result: tell(outcome, turn), site };
  if (await handoff.isRefused()) return { result: refuse("turn_refused"), site };
  if (!site) return { result: refuse("no_page"), site };
  const problem = (await allow({ sites: [site] }, turn)) ?? (await whyStopped(turn));
  if (problem) return { result: refuse(problem), site };
  await protectWhatYouType(turn); // before you start, in case a lock ends your turn
  const yours = await handoff.begin(asClaim(reason));
  await watchTyping(); // before Kavach's window tells you that it is your turn
  return { result: await waitForYou(yours, false, turn), site };
}

/** Call this when you press a button. The agent gets control back only after everything is protected. */
export async function endTurn(isDone: boolean, turn: Pick<Turn, "handoff" | "vault" | "border">): Promise<void> {
  if (!(await turn.handoff.current())) return;
  await onTheWay;
  await allNoted();
  await protectWhatYouType(turn);
  await turn.handoff.end(isDone ? "done" : "declined");
  await stopWatching();
}

/**
 * You may have logged in, so these sites count as private from now on, and the passwords you saved for them are masked, as
 * if Kavach had typed them. The browser may have filled one in without you typing it.
 */
async function protectWhatYouType(turn: Pick<Turn, "vault" | "border">): Promise<void> {
  await protect((await sitesNow()).filter((site) => site !== null), turn);
}

let onTheWay: Promise<void> = Promise.resolve(); // the pages that opened during your turn, one after the other

/** Call this when a page opens in any tab. During your turn you may only pass through a site, such as one where you log in. */
export function noteOnTheWay(tabId: number, address: string, turn: Pick<Turn, "handoff" | "vault" | "border">): void {
  if (!/^https?:/.test(address)) return;
  onTheWay = onTheWay.then(async () => {
    if (!(await turn.handoff.current()) || !(await isKavachTab(tabId)) || (await turn.vault.state()) !== "unlocked") return;
    await protect([new URL(address).origin], turn);
  }).catch(() => {}); // the vault was locked meanwhile, which ends your turn
}

async function protect(sites: string[], { vault, border }: Pick<Turn, "vault" | "border">): Promise<void> {
  for (const site of sites) await border.markPrivate(site);
  for (const { id, sites: allowed } of await vault.logins()) {
    if (allowed.some((site) => sites.includes(site))) await noteFilledLogin(id, vault);
  }
}

/** The addresses come from Chrome, and never from the page or the agent. */
export async function placesNow(vault: Vault): Promise<Place[]> {
  const logins = await vault.logins();
  return (await sitesNow()).map((site) => ({ site, hasLogin: logins.some(({ sites }) => site !== null && sites.includes(site)) }));
}

/** The site of the Kavach tab, and of every window that you have opened from it. */
async function sitesNow(): Promise<(string | null)[]> {
  const tabs = [await kavachTab(), ...(await heldTabs()).map(({ tab }) => tab)];
  return [...new Set(tabs.flatMap((tab) => (tab ? [tab.url ? new URL(tab.url).origin : null] : [])))];
}

/** Waits as long as one call may last. Your turn goes on after that. */
async function waitForYou(yours: YourTurn, isOlder: boolean, turn: Turn): Promise<ToolResult> {
  const { handoff, vault, signal } = turn;
  const ended = handoff.untilEnd();
  if (shown !== yours.id && !(isOlder && (await isWindowOpen()))) { // it may still be open from before the worker was stopped
    const over = AbortSignal.any([ended, vault.untilLock()]);
    void showWindow(over, WINDOW_HEIGHT, () => {}).catch(() => {}); // closing it isn't an answer: the panel still shows it
  }
  shown = yours.id;

  const timeLeft = yours.started + KAVACH_PASS_ASK_MS - Date.now();
  if (timeLeft > 0) {
    const callEnds = AbortSignal.timeout(Math.min(timeLeft, KAVACH_APPROVAL_MS));
    const first = AbortSignal.any([ended, signal, callEnds]);
    if (!first.aborted && (await handoff.current())) await new Promise((resolve) => first.addEventListener("abort", resolve, { once: true }));
  }
  if (signal.aborted) return refuse("cancelled");
  const outcome = await handoff.takeOutcome();
  if (outcome) return tell(outcome, turn);
  if (Date.now() < yours.started + KAVACH_PASS_ASK_MS) return { ok: true, tool: "hand_over", status: "waiting" };
  turn.asked.push({ kind: "turn", answer: "no_answer" });
  return refuse("no_answer"); // it is still your turn, because you might be typing
}

/** For the record and the receipt, if the agent never asks for it. */
export async function noteOutcome(turn: Turn): Promise<void> {
  const outcome = await turn.handoff.takeOutcome();
  if (outcome) tell(outcome, turn);
}

function tell(outcome: "done" | "declined", turn: Turn): ToolResult {
  turn.asked.push({ kind: "turn", answer: outcome === "done" ? "yes" : "no" });
  return outcome === "done" ? { ok: true, tool: "hand_over", status: "done" } : refuse("declined");
}
