// Remembers in which tabs a page couldn't be loaded, and why. To a tab, Chrome's error page is a page like any other,
// so its status says "complete". Only tab numbers and reasons are kept, in memory, and never an address.
import { reasonFor, type LoadProblem } from "./load-reasons.ts";
import { kavachTab } from "./tabs.ts";

const problems = new Map<number, LoadProblem>(); // by Chrome's number for the tab
const shown = new Map<number, string>(); // the last page that did come, for each tab
// Since the agent's last action: the tabs in which a page came, and those where Chrome called the load off before one did.
// It does that for a download and for an empty answer (204), with the same event for both.
const arrived = new Set<number>();
const calledOff = new Set<number>();

/** Call this when the worker starts. */
export function watchLoads(): void {
  chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, documentId }) => {
    if (frameId !== 0) return;
    shown.set(tabId, documentId);
    problems.delete(tabId);
    arrived.add(tabId);
    calledOff.delete(tabId);
  });
  chrome.webNavigation.onErrorOccurred.addListener(({ tabId, frameId, documentId, error }) => {
    if (frameId !== 0) return;
    const reason = reasonFor(error);
    if (reason) problems.set(tabId, shown.get(tabId) === documentId ? "cut_off" : reason);
    else if (!arrived.has(tabId) && !problems.has(tabId)) calledOff.add(tabId); // Chrome also calls off its own retry after an error
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    shown.delete(tabId);
    problems.delete(tabId);
  });
}

/** Call this before something that may open a page, so that it isn't blamed for the last one. */
export function expectLoad(tabId?: number): void {
  if (tabId !== undefined) problems.delete(tabId);
  arrived.clear();
  calledOff.clear();
}

/** Whether a load in this tab ended without a page. The tab still shows the page before it, or was closed by Chrome. */
export function wasCalledOff(tabId?: number): boolean {
  return tabId !== undefined && calledOff.has(tabId);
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
  return (await hasFailed()) ? "site_unreachable" : "no_page";
}

/** For a page that doesn't answer. One that was cut off halfway never will, and that isn't because of a message box. */
export async function whyNotAnswering(): Promise<"cut_off" | "not_answering"> {
  return (await hasFailed()) ? "cut_off" : "not_answering";
}

/** Whether Chrome says that the page in the current tab went wrong. */
export async function hasFailed(): Promise<boolean> {
  const tab = await kavachTab();
  const frame = tab && (await chrome.webNavigation.getFrame({ tabId: tab.id!, frameId: 0 }).catch(() => null));
  return frame?.errorOccurred ?? false;
}
