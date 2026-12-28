// The numbers the agent uses for links, buttons and fields, and which element each one means.
// A number is never used twice in an agent session, so one from an old page can't hit something new.
import type { PageItem } from "../../shared/messages.ts";
import { localStore, sessionStore } from "./store.ts";

const ITEMS = "items"; // in sessionStore
const NEXT_ID = "nextItemId"; // in localStore, because locking the vault must not start it again

export type ItemRef = {
  id: number;
  documentId: string; // Chrome's name for one loaded document. Loading the page again gives a new one.
  frameOrigin: string;
  inFrame: boolean; // not in the page itself
  localId: number; // the element's number inside that document
  label: string; // the real one, not masked
  type: PageItem["type"];
};

/** Gives each item its number, and forgets the items of earlier pages. An item seen before keeps its number. */
export async function rememberItems(items: Omit<ItemRef, "id">[]): Promise<number[]> {
  const nameOf = (item: Omit<ItemRef, "id">) => `${item.documentId} ${item.localId}`;
  const known = new Map((await savedItems()).map((item) => [nameOf(item), item.id]));
  let next = ((await localStore.get(NEXT_ID)) as number | undefined) ?? 1;

  const numbered = items.map((item) => ({ ...item, id: known.get(nameOf(item)) ?? next++ }));
  await localStore.set(NEXT_ID, next);
  await sessionStore.set(ITEMS, numbered);
  return numbered.map(({ id }) => id);
}

/** Null if the number is unknown, or from a page that has been left. */
export async function findItem(id: number): Promise<ItemRef | null> {
  return (await savedItems()).find((item) => item.id === id) ?? null;
}

/** A sandboxed frame has no site of its own, so it counts as part of the page that shows it. */
export function siteOf(item: ItemRef, pageSite: string): string {
  return item.frameOrigin === "null" ? pageSite : item.frameOrigin;
}

/** For a new agent session, which hasn't seen any numbers yet. */
export async function forgetItems(): Promise<void> {
  await sessionStore.remove(ITEMS);
  await localStore.remove(NEXT_ID);
}

async function savedItems(): Promise<ItemRef[]> {
  return ((await sessionStore.get(ITEMS)) as ItemRef[] | undefined) ?? [];
}
