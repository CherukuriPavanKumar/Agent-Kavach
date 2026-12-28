// Which tabs belong to Kavach, and which one the agent uses now. The agent can't see or use any other tab.
//
// A tab belongs to Kavach if Kavach opened it, or if a page in a Kavach tab opened it. If the agent's own click opened it,
// the agent goes on there. Otherwise you opened it, for example to sign in: then it is held for you until you release it.
// A small separate window is always held, because that is how sites ask you to sign in.
import { createQueue } from "./in-turn.ts";
import { localStore, sessionStore } from "./store.ts";

type KavachTab = {
  id: number; // Kavach's own number, which the agent uses. Never used twice in an agent session.
  chromeId: number;
  openedBy: number | null; // the Kavach tab it came from
  held: boolean; // yours for now, so the agent isn't told about it
};
type Book = { tabs: KavachTab[]; current: number | null };
export type NewTab = { id: number; from: number };

const BOOK = "tabs"; // in sessionStore, so locking the vault forgets them
const NEXT_ID = "nextTabId"; // in localStore, because locking the vault must not start it again

const inTurn = createQueue(); // two windows can open at almost the same time
let click: { opened?: number; newTab?: NewTab } | null = null; // the agent's click that is happening now

/** The tab the agent uses, or null. If it was closed, the agent goes on in the one that opened it, or in another. */
export async function kavachTab(): Promise<chrome.tabs.Tab | null> {
  const { tabs, current } = await loadBook();
  let next = tabs.find(({ id }) => id === current);
  while (next) {
    const open = next.held ? null : await chromeTab(next);
    if (open) return open;
    const { openedBy } = next;
    next = tabs.find(({ id }) => id === openedBy);
  }
  return (await usableTabs()).at(-1)?.tab ?? null;
}

/** The tabs the agent may use, oldest first. */
export function usableTabs(): Promise<{ id: number; tab: chrome.tabs.Tab }[]> {
  return openTabs((tab) => !tab.held);
}

/** The windows that are yours for now. */
export function heldTabs(): Promise<{ id: number; tab: chrome.tabs.Tab }[]> {
  return openTabs((tab) => tab.held);
}

/** Every Kavach tab that is open, also the ones that are yours for now. */
export function allTabs(): Promise<{ id: number; tab: chrome.tabs.Tab }[]> {
  return openTabs(() => true);
}

/** Whether a tab belongs to Kavach, also if it is held for you. "chromeId" is Chrome's number for it. */
export function isKavachTab(chromeId: number): Promise<boolean> {
  return inTurn(async () => (await loadBook()).tabs.some((tab) => tab.chromeId === chromeId)); // after one that is just being noted
}

/** Remembers a tab that Kavach itself has opened. */
export function addOwnTab(chromeId: number): Promise<void> {
  return inTurn(async () => void (await add({ chromeId, openedBy: null, held: false })));
}

/** Call this when Chrome says that a page in one tab has opened another tab or window. */
export function noteOpened(sourceId: number, chromeId: number): Promise<void> {
  return inTurn(async () => {
    const source = (await loadBook()).tabs.find((tab) => tab.chromeId === sourceId);
    if (!source) return; // one of your own tabs
    const inClick = click !== null && !source.held && (await kavachTab())?.id === sourceId;
    if (inClick) click = { opened: chromeId }; // before the next line, because Chrome closes a download's tab at once
    const byAgent = inClick && !(await isPopUp(chromeId));
    const id = await add({ chromeId, openedBy: source.id, held: !byAgent });
    if (byAgent) click = { opened: chromeId, newTab: { id, from: source.id } };
  });
}

/** A tab that opens during this is the agent's own. "opened" is Chrome's number for it, also if it is held or closed again. */
export async function whileClicking<T>(work: () => Promise<T>): Promise<{ result: T; opened?: number; newTab?: NewTab }> {
  click = {};
  try {
    const result = await work();
    await inTurn(async () => {}); // a tab may be about to be noted
    return { result, opened: click.opened, newTab: click.newTab };
  } finally {
    click = null;
  }
}

/** Lets the agent go on in another of its tabs, and shows it to you. Gives null if it has no such tab. */
export async function useTab(id: number): Promise<chrome.tabs.Tab | null> {
  const wanted = (await usableTabs()).find((tab) => tab.id === id);
  if (!wanted) return null;
  await change((book) => (book.current = id));
  return (await chrome.tabs.update(wanted.tab.id!, { active: true })) ?? wanted.tab;
}

/** You are done with a window. The agent may go on there, or it never will. */
export function releaseTab(id: number, forAgent: boolean): Promise<void> {
  return change((book) => {
    const tab = book.tabs.find((tab) => tab.id === id && tab.held);
    if (!tab) return;
    if (forAgent) {
      tab.held = false;
      book.current = id;
    } else {
      book.tabs = book.tabs.filter((one) => one !== tab);
    }
  });
}

/** For a new agent session, which hasn't seen any numbers yet. */
export function forgetTabs(): Promise<void> {
  return inTurn(async () => {
    await sessionStore.remove(BOOK);
    await localStore.remove(NEXT_ID);
  });
}

// ---- Inside this file ----

async function add(tab: Omit<KavachTab, "id">): Promise<number> {
  const id = ((await localStore.get(NEXT_ID)) as number | undefined) ?? 1;
  await localStore.set(NEXT_ID, id + 1);
  const book = await loadBook();
  book.tabs.push({ id, ...tab });
  if (!tab.held) book.current = id;
  await sessionStore.set(BOOK, book);
  return id;
}

function change(work: (book: Book) => void): Promise<void> {
  return inTurn(async () => {
    const book = await loadBook();
    work(book);
    await sessionStore.set(BOOK, book);
  });
}

async function openTabs(which: (tab: KavachTab) => boolean) {
  const { tabs } = await loadBook();
  const found = await Promise.all(tabs.filter(which).map(async (one) => ({ id: one.id, tab: await chromeTab(one) })));
  return found.flatMap(({ id, tab }) => (tab ? [{ id, tab }] : []));
}

function chromeTab({ chromeId }: KavachTab): Promise<chrome.tabs.Tab | null> {
  return chrome.tabs.get(chromeId).catch(() => null); // it fails once the tab is closed
}

/** If it can't be known, it counts as one, so that it is held. */
async function isPopUp(chromeId: number): Promise<boolean> {
  try {
    const { windowId } = await chrome.tabs.get(chromeId);
    return (await chrome.windows.get(windowId)).type !== "normal";
  } catch {
    return true;
  }
}

async function loadBook(): Promise<Book> {
  return ((await sessionStore.get(BOOK)) as Book | undefined) ?? { tabs: [], current: null };
}
