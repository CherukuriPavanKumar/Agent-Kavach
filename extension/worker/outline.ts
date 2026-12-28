// Turns a long page into an outline, and finds one section of it again. Works on the masked page, so nothing new can
// slip through. The rules are in section 8 of the version 2 design.
import { OUTLINE_OVER_CHARS } from "../../shared/config.ts";
import type { OutlineEntry, PageItem } from "../../shared/messages.ts";
import type { MarkedItem, MarkedPage, Place } from "./marks.ts";
import { sizeOf, splitPage } from "./parts.ts";

const HEADING_CHARS = 100;
const PAGE_START = 0; // stands for what comes before the first heading. Elements are numbered from 1.

/** An entry that has no ID yet. "start" says which section it is. An entry for a part has none. */
export type Draft = { entry: OutlineEntry; start?: Place };
type Section = { start: Place; level?: number; items: MarkedItem[] };

export function isLong(page: MarkedPage): boolean {
  return sizeOf(page) > OUTLINE_OVER_CHARS;
}

/** One entry for each section, or for each part if the headings don't help. Null if there would be only one. */
export function outlineOf(page: MarkedPage): Draft[] | null {
  const sections = usefulSections(page);
  if (sections.length > 0) return sections.map(draftOf);
  const parts = splitPage(page);
  return parts.length > 1 ? parts.map(({ part, items }) => ({ entry: { part, ...describe(items, firstWords(items)) } })) : null;
}

/** The page with only this section: from its heading to the next one in the outline. Null if it is gone. */
export function sectionOf(page: MarkedPage, { documentId, localId }: Place): MarkedPage | null {
  // If the page has changed since its outline was made, that may have other sections now. Then any heading ends this one.
  const found = [...usefulSections(page), ...cut(page.items, startsIn(page.items))].find(({ start }) => {
    return start.documentId === documentId && start.localId === localId;
  });
  return found ? { ...page, items: found.items } : null;
}

/**
 * The sections of the outline. With too many headings, the smallest ones are left out, and their text belongs to the
 * bigger heading above them. Gives none if splitting the page into parts would say more about it.
 */
function usefulSections(page: MarkedPage): Section[] {
  const starts = startsIn(page.items);
  const enough = Math.max(2, splitPage(page).length);
  const mostChars = Math.min(sizeOf(page) / 2, OUTLINE_OVER_CHARS); // it must not be a long page itself
  const levels = [...new Set(starts.map(({ level }) => level))].sort((a, b) => b - a);
  for (const smallest of levels) {
    const sections = cut(page.items, starts.filter(({ level }) => level <= smallest));
    if (sections.length < enough) return [];
    if (sizeOf(sections.map((section) => draftOf(section).entry)) <= mostChars) return sections;
  }
  return [];
}

type Start = Place & { level: number; at: number }; // "at" is the position of its first item

function startsIn(items: MarkedItem[]): Start[] {
  return items.flatMap(({ mark }, at) => {
    const isSame = mark?.heading?.localId === items[at - 1]?.mark?.heading?.localId; // a heading can be several items
    return mark?.heading && !isSame ? [{ ...mark.heading, at }] : [];
  });
}

function cut(items: MarkedItem[], starts: Start[]): Section[] {
  const [first] = starts;
  if (!first) return [];
  const sections = starts.map(({ documentId, localId, level, at }, i): Section => {
    return { start: { documentId, localId }, level, items: items.slice(at, starts[i + 1]?.at) };
  });
  const before: Section = { start: { documentId: first.documentId, localId: PAGE_START }, items: items.slice(0, first.at) };
  return before.items.length > 0 ? [before, ...sections] : sections;
}

function draftOf({ start, level, items }: Section): Draft {
  if (level === undefined) return { entry: describe(items, firstWords(items)), start };
  const words = firstWords(items.filter(({ mark }) => mark?.heading?.localId === start.localId));
  const heading = words.heading.replace(/[\s[(]+$/, ""); // where the line went on with something like "[edit]"
  return { entry: { ...describe(items, { ...words, heading }), level }, start };
}

/** What the agent gets to know about some items. A count of nothing is left out, to keep the outline short. */
function describe(items: MarkedItem[], heading: Pick<OutlineEntry, "heading" | "frame">): OutlineEntry {
  const count = (...types: PageItem["type"][]) => items.filter(({ type }) => types.includes(type)).length;
  const counts = {
    links: count("link"),
    buttons: count("button"),
    fields: count("field", "checkbox", "choice"),
    forms: new Set(items.flatMap(({ mark }) => mark?.form ?? [])).size,
  };
  return { ...heading, characters: sizeOf(items), ...Object.fromEntries(Object.entries(counts).filter(([, many]) => many > 0)) };
}

/** The words that some items start with. Only from one site, because Kavach remembers which site a text came from. */
function firstWords(items: MarkedItem[]): Pick<OutlineEntry, "heading" | "frame"> {
  const frame = items[0]?.frame;
  let words = "";
  for (const item of items) {
    if (item.frame !== frame || words.length > HEADING_CHARS) break;
    words = `${words} ${"text" in item ? item.text : item.label}`.trim();
  }
  const heading = words.length > HEADING_CHARS ? `${words.slice(0, HEADING_CHARS)}…` : words;
  return { heading, ...(frame !== undefined && { frame }) };
}
