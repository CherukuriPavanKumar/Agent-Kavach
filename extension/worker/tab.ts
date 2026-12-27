// The Kavach tab: the only tab the agent can use.
import { sessionStore } from "./store.ts";

const TAB = "kavachTab"; // in sessionStore, so locking the vault forgets it too
const LOAD_WAIT_MS = 15_000;

/** The Kavach tab, or null if there isn't one or it has been closed. */
export async function kavachTab(): Promise<chrome.tabs.Tab | null> {
  const id = (await sessionStore.get(TAB)) as number | undefined;
  if (id === undefined) return null;
  return chrome.tabs.get(id).catch(() => null); // it fails once the tab is closed
}

export function forgetTab(): Promise<void> {
  return sessionStore.remove(TAB);
}

/** Opens the address in the Kavach tab, or in a new one. Waits until it has loaded, or 15 seconds. */
export async function openInKavachTab(address: string): Promise<void> {
  let tabId = (await kavachTab())?.id;
  const loaded = Promise.withResolvers<void>();
  const onUpdated = (id: number, change: chrome.tabs.OnUpdatedInfo) => {
    if (id === tabId && change.status === "complete") loaded.resolve();
  };
  chrome.tabs.onUpdated.addListener(onUpdated); // before opening, so a fast page isn't missed
  const giveUp = setTimeout(loaded.resolve, LOAD_WAIT_MS);
  try {
    if (tabId === undefined) {
      tabId = (await chrome.tabs.create({ url: address })).id!;
      await sessionStore.set(TAB, tabId);
    } else {
      await chrome.tabs.update(tabId, { url: address });
    }
    await loaded.promise;
  } finally {
    clearTimeout(giveUp);
    chrome.tabs.onUpdated.removeListener(onUpdated);
  }
}
