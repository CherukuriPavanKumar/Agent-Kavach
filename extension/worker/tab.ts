// The Kavach tab: the only tab the agent can use. Opens pages in it, and talks to the script inside them.
import { SETTLE_MS } from "../../shared/config.ts";
import type { ContentMessage, DocumentRead, Timed } from "../content-messages.ts";
import { sessionStore } from "./store.ts";

const TAB = "kavachTab"; // in sessionStore, so locking the vault forgets it too
const LOAD_WAIT_MS = 15_000;
const PAGE_WAIT_MS = 10_000; // for a very long or very busy page
const ANSWER_WAIT_MS = 5000;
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

/** The site the Kavach tab shows, or null if there is no tab, or it shows one of Chrome's own pages. */
export async function kavachSite(): Promise<string | null> {
  const address = (await kavachTab())?.url; // Chrome only tells it for web pages
  return address ? new URL(address).origin : null;
}

/** For a page that is stuck, for example because it shows a message box. */
export class NotAnswering extends Error {}

/** For .catch(): a page that has been left gives this value, but one that is stuck is still an error. */
export function ifGone<T>(value: T): (error: unknown) => T {
  return (error) => {
    if (error instanceof NotAnswering) throw error;
    return value;
  };
}

/** Asks the script inside one document. Fails if that document is gone, or doesn't answer in time. */
export async function askContent<T>(documentId: string, message: ContentMessage, ms = ANSWER_WAIT_MS): Promise<T> {
  const tab = await kavachTab();
  if (!tab) throw new Error("The Kavach tab is closed");
  const timed: ContentMessage & Timed = { ...message, until: Date.now() + ms };
  return inTime(ms, () => chrome.tabs.sendMessage(tab.id!, timed, { documentId }));
}

export type ReadFrame = DocumentRead & { documentId: string };

/** Reads the page and every frame in it. Not masked yet. Gives null if there is no page that can be read. */
export async function readFrames(): Promise<ReadFrame[] | null> {
  const answers = await askFrames<DocumentRead>({ do: "read" });
  const frames = answers.map(({ answer, documentId }) => ({ ...answer, documentId }));
  return frames.some(({ path }) => path.length === 0) ? frames : null;
}

/** A code for everything that can be seen in the tab. A page that loads again gets another code. */
export async function lookAtPage(): Promise<string> {
  const frames = await askFrames<number>({ do: "look" });
  return frames.map(({ documentId, answer }) => `${documentId} ${answer}`).sort().join();
}

/** Asks every frame the same. Leaves out the ones that give nothing. */
async function askFrames<T>(message: ContentMessage): Promise<{ documentId: string; answer: T }[]> {
  const answers = (await addScript(PAGE_WAIT_MS)).map(async ({ documentId, frameId }) => {
    const answer =
      frameId === 0
        ? askContent<T | null>(documentId, message, PAGE_WAIT_MS).catch(ifGone(null))
        : askContent<T | null>(documentId, message, FRAME_WAIT_MS).catch(() => null);
    return { documentId, answer: await answer };
  });
  return (await Promise.all(answers)).filter((one): one is { documentId: string; answer: Awaited<T> } => one.answer !== null);
}

/** Waits after a click until the page is still and nothing is loading, or 5 seconds. */
export async function waitUntilSettled(clickedDocument: string): Promise<void> {
  const deadline = Date.now() + SETTLE_MS;
  const timeLeft = () => Math.max(1, deadline - Date.now());
  while (Date.now() < deadline) {
    if ((await kavachTab())?.status === "complete" && (await isStill(clickedDocument, timeLeft))) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function isStill(clickedDocument: string, timeLeft: () => number): Promise<boolean> {
  try {
    const documents = (await addScript(timeLeft())).filter(
      ({ frameId, documentId }) => frameId === 0 || documentId === clickedDocument,
    );
    await Promise.all(documents.map(({ documentId }) => askContent(documentId, { do: "settle" }, timeLeft())));
    return documents.length > 0 && (await kavachTab())?.status === "complete";
  } catch {
    return false; // the page was left meanwhile, so the new one is waited for
  }
}

/** Adds Kavach's script to every frame that doesn't have it. Gives none on Chrome's own pages and error pages. */
async function addScript(ms: number) {
  const tab = await kavachTab();
  if (!tab) return [];
  const added = inTime(ms, () =>
    chrome.scripting.executeScript({
      target: { tabId: tab.id!, allFrames: true },
      files: ["content/main.js"],
      injectImmediately: true, // otherwise one slow frame would hold up the whole page
    }),
  );
  return added.catch(ifGone([]));
}

async function inTime<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const { promise: tooSlow, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new NotAnswering()), ms);
  try {
    return await Promise.race([work(), tooSlow]);
  } finally {
    clearTimeout(timer);
  }
}
