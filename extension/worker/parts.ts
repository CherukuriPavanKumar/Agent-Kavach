// Splits a long page into parts. Claude Code saves results over 50,000 characters in a file on disk,
// and a page should not end up there. Works on the masked page, so that no value is cut in half before masking.
import { PART_CHARS } from "../../shared/config.ts";
import type { MarkedItem, MarkedPage } from "./marks.ts";

const TEXT_CHARS = 8000; // the longest text in one item
const LABEL_CHARS = 1000; // the longest label, title or address

export function splitPage(page: MarkedPage): MarkedPage[] {
  const parts: MarkedItem[][] = [[]];
  let used = 0;
  for (const item of page.items.flatMap(fitItem)) {
    const size = sizeOf(item) + 1;
    if (used + size > PART_CHARS && used > 0) {
      parts.push([]);
      used = 0;
    }
    parts.at(-1)!.push(item);
    used += size;
  }
  const address = shorten(page.address);
  const title = shorten(page.title);
  const tabs = page.tabs && { tabs: page.tabs.map((tab) => ({ ...tab, address: shorten(tab.address) })) };
  return parts.map((items, i) => ({ ...page, ...tabs, address, title, part: i + 1, parts: parts.length, items }));
}

/** Makes sure that no item is too long for a part. */
function fitItem(item: MarkedItem): MarkedItem[] {
  switch (item.type) {
    case "text":
      return splitText(item.text).map((text) => ({ ...item, text }));
    case "image":
      return [{ ...item, text: shorten(item.text) }];
    case "choice": {
      const { label, selected } = item;
      return [{ ...item, label: shorten(label), selected: shorten(selected), options: fitOptions(item.options) }];
    }
    default:
      return [{ ...item, label: shorten(item.label) }];
  }
}

/** Halves the text, between two words, until every piece is short enough. */
function splitText(text: string): string[] {
  if (sizeOf(text) <= TEXT_CHARS) return [text];
  const middle = Math.floor(text.length / 2);
  const space = text.lastIndexOf(" ", middle);
  const [end, next] = space > 0 ? [space, space + 1] : [middle, middle];
  return [...splitText(text.slice(0, end)), ...splitText(text.slice(next))];
}

function fitOptions(options: string[]): string[] {
  const fitting: string[] = [];
  let used = 0;
  for (const option of options.map(shorten)) {
    used += sizeOf(option) + 1;
    if (used > TEXT_CHARS) return [...fitting, `… and ${options.length - fitting.length} more`];
    fitting.push(option);
  }
  return fitting;
}

function shorten(text: string): string {
  let short = text;
  while (sizeOf(short) > LABEL_CHARS) short = short.slice(0, Math.floor(short.length / 2));
  return short === text ? text : `${short}…`;
}

/** Its length once written as JSON, where some characters take up to six. Kavach's own marks aren't sent, so they don't count. */
export function sizeOf(value: unknown): number {
  return JSON.stringify(value, (name, inside) => (name === "mark" ? undefined : inside)).length;
}
