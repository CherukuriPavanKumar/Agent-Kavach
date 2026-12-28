// Notices what you type during your turn, in every page of every Kavach tab. What is kept of it is in your-words.ts.
import type { TypingMessage } from "../content-messages.ts";
import type { Handoff } from "./handoff.ts";
import { createQueue } from "./in-turn.ts";
import { forgetYours, noteYours } from "./outgoing.ts";
import { inTime } from "./tab.ts";
import { allTabs, isKavachTab } from "./tabs.ts";
import type { Vault } from "./vault.ts";

const SCRIPT_WAIT_MS = 1000; // a page that is stuck mustn't hold up your turn

const inTurn = createQueue(); // each text is compared with the one before it

/** Call this when your turn begins. */
export async function watchTyping(): Promise<void> {
  const tabs = await allTabs();
  await Promise.all(tabs.map(({ tab }) => addWatcher({ tabId: tab.id!, allFrames: true })));
}

/** Call this for every page that opens in any tab, also in a frame. */
export async function watchNewPage(tabId: number, documentId: string, handoff: Handoff): Promise<void> {
  if ((await handoff.current()) && (await isKavachTab(tabId))) await addWatcher({ tabId, documentIds: [documentId] });
}

/** Call this when a tab has just become one of Kavach's, because its first page may have opened a moment before. */
export async function watchNewTab(tabId: number, handoff: Handoff): Promise<void> {
  if ((await handoff.current()) && (await isKavachTab(tabId))) await addWatcher({ tabId, allFrames: true });
}

/** It fails on Chrome's own pages, and nothing there can reach the agent. */
function addWatcher(target: chrome.scripting.InjectionTarget): Promise<unknown> {
  return inTime(SCRIPT_WAIT_MS, () => chrome.scripting.executeScript({ target, files: ["content/your-turn.js"], injectImmediately: true })).catch(() => {});
}

/** Notes what a page's watcher reports. Gives false if it isn't your turn, and then nothing is kept and the watcher stops. */
export function noteTyping({ typed }: TypingMessage, sender: chrome.runtime.MessageSender, { handoff, vault }: { handoff: Handoff; vault: Vault }): Promise<boolean> {
  return inTurn(async () => {
    const turn = await handoff.current();
    if (!turn || sender.tab?.id === undefined || !(await isKavachTab(sender.tab.id))) return false;
    for (const { field, text } of typed) await noteYours(`${turn.id} ${sender.documentId} ${field}`, text, vault);
    return true;
  });
}

/** Resolves once everything that you typed until now is noted. */
export function allNoted(): Promise<void> {
  return inTurn(async () => {});
}

/** Call this when your turn has ended. */
export async function stopWatching(): Promise<void> {
  const tabs = await allTabs();
  await Promise.all(tabs.map(({ tab }) => chrome.tabs.sendMessage(tab.id!, { do: "stop_watching" }).catch(() => {})));
}

/** For a new agent session. */
export function forgetTyping(): Promise<void> {
  return inTurn(forgetYours);
}
