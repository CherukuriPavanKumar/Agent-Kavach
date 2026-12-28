// Remembers in which tabs a page couldn't be loaded, and why. To a tab, Chrome's error page is a page like any other,
// so its status says "complete". Only tab numbers and reasons are kept, in memory, and never an address.
import { reasonFor, type LoadProblem } from "./load-reasons.ts";
import { kavachTab } from "./tabs.ts";

const problems = new Map<number, LoadProblem>(); // by Chrome's number for the tab
const shown = new Map<number, string>(); // the last page that did come, for each tab

/** Call this when the worker starts. */
export function watchLoads(): void {
  chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, documentId }) => {
    if (frameId !== 0) return;
    shown.set(tabId, documentId);
    problems.delete(tabId);
  });
  chrome.webNavigation.onErrorOccurred.addListener(({ tabId, frameId, documentId, error }) => {
    const reason = reasonFor(error);
    if (frameId !== 0 || !reason || shown.get(tabId) === documentId) return; // the last: a page that was cut off halfway
    problems.set(tabId, reason);
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    shown.delete(tabId);
    problems.delete(tabId);
  });
}

/** Call this before opening something in a tab, so that the next page isn't blamed for the last one. */
export function forgetProblem(tabId: number): void {
  problems.delete(tabId);
}

/** Why the current tab shows no page of a site. Null if nothing went wrong, as far as is known. */
export async function loadProblem(): Promise<LoadProblem | null> {
  return problems.get((await kavachTab())?.id ?? -1) ?? null;
}

/** Whether the current tab has never shown anything, because its first site hasn't answered yet. Kavach can't look into it then. */
export async function isStillEmpty(): Promise<boolean> {
  const tab = await kavachTab();
  return tab?.pendingUrl !== undefined && !tab.url;
}

/** For a tab in which nothing can be read. Also right if the worker was stopped, and has forgotten the reason. */
export async function whyNothingToRead(): Promise<"site_unreachable" | "no_page"> {
  const tab = await kavachTab();
  if (!tab) return "no_page";
  const frame = await chrome.webNavigation.getFrame({ tabId: tab.id!, frameId: 0 }).catch(() => null);
  return frame?.errorOccurred ? "site_unreachable" : "no_page";
}
