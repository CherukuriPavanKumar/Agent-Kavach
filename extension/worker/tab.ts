// The Kavach tab: the only tab the agent can use. Opens pages in it, and talks to the script inside them.
import { SETTLE_MS } from "../../shared/config.ts";
import type { ContentMessage, DocumentRead } from "../content-messages.ts";
import { sessionStore } from "./store.ts";

const TAB = "kavachTab"; // in sessionStore, so locking the vault forgets it too
const LOAD_WAIT_MS = 15_000;
const PAGE_WAIT_MS = 10_000; // for a very long or very busy page
const FRAME_WAIT_MS = 3000; // a frame that doesn't answer mustn't hold up the page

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

/** Asks the script inside one document. Fails if that document is gone. */
export async function askContent<T>(documentId: string, message: ContentMessage): Promise<T> {
  const tab = await kavachTab();
  if (!tab) throw new Error("The Kavach tab is closed");
  return chrome.tabs.sendMessage(tab.id!, message, { documentId });
}

export type ReadFrame = DocumentRead & { documentId: string };

/** Reads the page and every frame in it. Not masked yet. Gives null if there is no page that can be read. */
export async function readFrames(): Promise<ReadFrame[] | null> {
  const answers = (await addScript(PAGE_WAIT_MS)).map(async ({ documentId, frameId }) => {
    const wait = frameId === 0 ? PAGE_WAIT_MS : FRAME_WAIT_MS;
    const read = await inTime(wait, () => askContent<DocumentRead | null>(documentId, { do: "read" }));
    return read && { ...read, documentId };
  });
  const frames = (await Promise.all(answers)).filter((frame) => frame !== null);
  return frames.some(({ path }) => path.length === 0) ? frames : null;
}

/** Waits after a click until the page is still and nothing is loading, or 5 seconds. */
export async function waitUntilSettled(clickedDocument: string): Promise<void> {
  const deadline = Date.now() + SETTLE_MS;
  const timeLeft = () => Math.max(0, deadline - Date.now());
  while (timeLeft() > 0) {
    if ((await kavachTab())?.status === "complete") {
      const documents = (await addScript(timeLeft()))
        .filter(({ frameId, documentId }) => frameId === 0 || documentId === clickedDocument)
        .map(({ documentId }) => askContent<boolean>(documentId, { do: "settle" }));
      // This fails if the page is left meanwhile. Then the new page is waited for.
      const still = documents.length > 0 && (await inTime(timeLeft(), () => Promise.all(documents)));
      if (still && (await kavachTab())?.status === "complete") return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Adds Kavach's script to every frame that doesn't have it. Gives none on Chrome's own pages and error pages. */
async function addScript(ms: number) {
  const tab = await kavachTab();
  if (!tab) return [];
  const added = await inTime(ms, () =>
    chrome.scripting.executeScript({
      target: { tabId: tab.id!, allFrames: true },
      files: ["content/main.js"],
      injectImmediately: true, // otherwise one slow frame would hold up the whole page
    }),
  );
  return added ?? [];
}

/** Gives null if the work fails or takes too long. */
async function inTime<T>(ms: number, work: () => Promise<T>): Promise<T | null> {
  let timer;
  const tooSlow = new Promise<null>((resolve) => (timer = setTimeout(resolve, ms, null)));
  try {
    return await Promise.race([work(), tooSlow]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
