// The numbers the agent uses for links, buttons and fields, and which element each one means.
// A number is never used twice in an agent session, so one from an old page can't hit something new.
import { toBase64Url } from "../../shared/bytes.ts";
import type { PageItem } from "../../shared/messages.ts";
import { fingerprinter, newKey } from "./fingerprint.ts";
import type { Place } from "./marks.ts";
import { localStore, sessionStore } from "./store.ts";

const ITEMS = "items"; // in sessionStore
const LABEL_KEY = "itemLabelKey"; // in sessionStore: for the fingerprints of labels
const NEXT_ID = "nextItemId"; // in localStore, because locking the vault must not start it again

export type ItemRef = {
  id: number;
  documentId: string; // Chrome's name for one loaded document. Loading the page again gives a new one.
  frameOrigin: string;
  inFrame: boolean; // not in the page itself
  localId: number; // the element's number inside that document
  labelTag: string; // a fingerprint of its real label, because that can have something private in it
  type: PageItem["type"] | "section"; // a section can only be opened, with read_page
};

/** An item as it was read, with its real label. */
export type FoundItem = Omit<ItemRef, "id" | "labelTag"> & { label: string };

/** Gives each item its number, and forgets the items of earlier pages. An item seen before keeps its number. */
export async function rememberItems(items: FoundItem[]): Promise<number[]> {
  const saved = await savedItems();
  const tagOf = await labelTags();
  const tagged = await Promise.all(items.map(async ({ label, ...item }) => ({ ...item, labelTag: await tagOf(label) })));
  return remember(tagged, saved.filter(isElement), saved.filter((item) => !isElement(item)));
}

/** The same for the sections of a page's outline. An element can be both, and then it has two numbers. */
export async function rememberSections(places: Place[], site: string): Promise<number[]> {
  const saved = await savedItems();
  const sections = places.map((place) => ({ ...place, frameOrigin: site, inFrame: false, labelTag: "", type: "section" as const }));
  return remember(sections, saved.filter((item) => !isElement(item)), saved.filter(isElement));
}

function isElement({ type }: ItemRef): boolean {
  return type !== "section";
}

/** Saves the new items in place of the old ones. The others stay. */
async function remember(items: Omit<ItemRef, "id">[], old: ItemRef[], others: ItemRef[]): Promise<number[]> {
  const nameOf = (item: Omit<ItemRef, "id">) => `${item.documentId} ${item.localId}`;
  const known = new Map(old.map((item) => [nameOf(item), item.id]));
  let next = ((await localStore.get(NEXT_ID)) as number | undefined) ?? 1;

  const numbered = items.map((item) => ({ ...item, id: known.get(nameOf(item)) ?? next++ }));
  await localStore.set(NEXT_ID, next);
  await sessionStore.set(ITEMS, [...others, ...numbered]);
  return numbered.map(({ id }) => id);
}

/** Null if the number is unknown, or from a page that has been left. */
export async function findItem(id: number): Promise<ItemRef | null> {
  return (await savedItems()).find((item) => item.id === id) ?? null;
}

/** The numbers the agent knows some elements of a page by. Undefined for one that it hasn't read. */
export async function idsOf(documentId: string, localIds: number[]): Promise<(number | undefined)[]> {
  const known = (await savedItems()).filter((item) => isElement(item) && item.documentId === documentId);
  return localIds.map((localId) => known.find((item) => item.localId === localId)?.id);
}

/** Whether an element still has the label that it had when the page was read. */
export async function isStillCalled(item: ItemRef, label: string): Promise<boolean> {
  return item.labelTag === (await (await labelTags())(label));
}

async function labelTags(): Promise<(label: string) => Promise<string>> {
  let key = (await sessionStore.get(LABEL_KEY)) as string | undefined;
  if (!key) await sessionStore.set(LABEL_KEY, (key = newKey()));
  const sign = await fingerprinter(key);
  return async (label) => toBase64Url(await sign(label));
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
