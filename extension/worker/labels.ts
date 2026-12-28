// The labels the agent sees in place of real values, and which value each one stands for.
import type { PatternKind } from "./patterns.ts";
import type { YourText } from "./your-words.ts";

/** Matches text that looks like a label, such as [MY_EMAIL] or [EMAIL_1]. */
export const LABEL = /\[(\s*[A-Z][A-Z0-9_]*\s*)\]/;
/** Matches only the labels Kavach itself makes, so that text such as "[BUG]" can still be typed. */
export const KAVACH_LABEL = /\[\s*(MY_(?:NAME|EMAIL|PHONE|ADDRESS|OTHER)(?:_\d+)?|(?:EMAIL|PHONE|CARD|CODE|YOU_TYPED)_\d+|PASSWORD|HIDDEN)\s*\]/i;
/** Matches a label without its brackets, when there is nothing else. "PASSWORD" could be an ordinary word. */
export const BARE_LABEL = /^\s*(?:MY_(?:NAME|EMAIL|PHONE|ADDRESS|OTHER)(?:_\d+)?|(?:EMAIL|PHONE|CARD|CODE|YOU_TYPED)_\d+)\s*$/;
/** Matches the start of a vault reference, such as {{vault:shop.password}}. */
export const VAULT_REFERENCE = /\{\{\s*vault:/i;

/** The label is without its brackets. Two values with the same key are the same value written differently. */
export type Label = { label: string; key: string; value: string; seenOn: string[] };
export type LabelBook = { labels: Label[]; next: Record<PatternKind, number> & { YOU_TYPED?: number } };

export function emptyBook(): LabelBook {
  return { labels: [], next: { EMAIL: 1, PHONE: 1, CARD: 1, CODE: 1 } };
}

/** The label for a value found by its shape. The same value always gets the same label. */
export function labelFor(book: LabelBook, kind: PatternKind, value: string, site: string): string {
  const key = keyOf(kind, value);
  let known = book.labels.find((label) => label.key === key);
  if (!known) {
    known = { label: `${kind}_${book.next[kind]++}`, key, value, seenOn: [] };
    book.labels.push(known);
  }
  addSite(known, site);
  return known.label;
}

/** The label for something you typed during your turn. There is no value to remember, only a number. */
export function labelForYours(book: LabelBook, one: YourText): string {
  if (one.number === undefined) {
    one.number = book.next.YOU_TYPED ?? 1;
    book.next.YOU_TYPED = one.number + 1;
  }
  return `YOU_TYPED_${one.number}`;
}

/** Remembers that one of the user's own details was seen on a site. Each of its values is remembered apart. */
export function noteDetail(book: LabelBook, label: string, value: string, site: string): void {
  const key = `${label} ${value}`;
  let known = book.labels.find((label) => label.key === key);
  if (!known) {
    known = { label, key, value, seenOn: [] };
    book.labels.push(known);
  }
  addSite(known, site);
}

export function findLabel(book: LabelBook, label: string): Label | undefined {
  return book.labels.find((known) => known.label === label);
}

function addSite(label: Label, site: string): void {
  if (!label.seenOn.includes(site)) label.seenOn.push(site);
}

/** Emails ignore case, and numbers ignore spaces and punctuation. Codes must be exactly the same. */
function keyOf(kind: PatternKind, value: string): string {
  if (kind === "CODE") return `${kind} ${value}`;
  if (kind === "EMAIL") return `${kind} ${value.toLowerCase()}`;
  return `${kind} ${value.replace(/\D/g, "")}`;
}
