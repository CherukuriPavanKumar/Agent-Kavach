// Decides how much of a masked page the agent gets: all of it, an outline, one section or one part.
import type { RefusalCode } from "../../shared/refusals.ts";
import { findItem, rememberSections } from "./items.ts";
import type { MarkedPage } from "./marks.ts";
import { isLong, outlineOf, sectionOf } from "./outline.ts";
import { splitPage } from "./parts.ts";

/** What the agent asked read_page for. */
export type Wanted = { part?: number; section?: number };

/** "site" is where the page is from. Gives the reason if there is no such section. */
export async function choose(whole: MarkedPage, { part, section }: Wanted, site: string): Promise<MarkedPage | RefusalCode> {
  if (section !== undefined) {
    const item = await findItem(section);
    if (item && item.type !== "section") return "wrong_kind";
    const found = item && sectionOf(whole, item);
    return found ? partOf(found, part) : "stale_id";
  }
  const drafts = part === undefined && isLong(whole) ? outlineOf(whole) : null;
  if (!drafts) return partOf(whole, part);
  const ids = (await rememberSections(drafts.flatMap(({ start }) => start ?? []), site)).values();
  const outline = drafts.map(({ entry, start }) => (start ? { id: ids.next().value!, ...entry } : entry));
  return { ...partOf(whole), items: [], outline };
}

/** A part past the end gives the last one. */
function partOf(page: MarkedPage, part = 1): MarkedPage {
  const parts = splitPage(page);
  return parts[part - 1] ?? parts.at(-1)!;
}
