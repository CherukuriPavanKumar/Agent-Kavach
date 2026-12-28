// What Kavach notes about the items of a page, so that it can make an outline. The agent never gets these notes.
import type { Page, PageItem } from "../../shared/messages.ts";

/** An element in one loaded document. Loading the page again gives another document. */
export type Place = { documentId: string; localId: number };
export type Mark = {
  heading?: Place & { level: number }; // the heading this item is, or is in
  form?: string; // a name for the form this field or button is in
};
export type MarkedItem = PageItem & { mark?: Mark };
export type MarkedPage = Omit<Page, "items"> & { items: MarkedItem[] };

export function withoutMarks(page: MarkedPage): Page {
  return { ...page, items: page.items.map(({ mark: _, ...item }) => item as PageItem) };
}
