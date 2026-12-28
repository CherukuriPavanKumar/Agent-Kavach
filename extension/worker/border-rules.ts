// Finds out whether text from one site may be on its way to another. The rules are in section 6 of the version 2 design.
// It finds copies, also with other case or punctuation. It can't find text that was rewritten, translated or encoded.
import type { Flow, Page } from "../../shared/messages.ts";
import { isLogOut } from "./log-out.ts";
import { stringsOf } from "./masking.ts";
import { withoutQuotes } from "./pass-terms.ts";

/** A site the agent has read. The text is null if the site is private, or if its text is no longer kept. */
export type Source = { site: string; text: string | null };
/** Stands for sites that were read before the browser was restarted. Their names are not on disk. */
export const UNKNOWN = "unknown";
/** The sites a text was copied from, and the private ones it may be from. */
export type Crossing = { copiedFrom: string[]; maybeFrom: string[] };

/** Something the agent wrote, ready to compare. */
export type Moving = {
  isEmpty: boolean;
  words: string[];
  wholes: string[]; // each is a copy if all of it is found, and it is long enough
};

/** Stands for a destination that Kavach can't make out. */
export const ELSEWHERE = "elsewhere";
/** Longer texts aren't compared, because Kavach couldn't react to "Stop now" meanwhile. They may be from anywhere. */
export const MAX_COMPARED = 5000;

const WHOLE_CHARS = 8;
const WORDS_IN_A_ROW = 4;
const DIGIT_WORD_CHARS = 5;

/** Null if nothing needs a question. */
export function findCrossing(moving: Moving, to: string, sources: Source[]): Crossing | null {
  if (moving.isEmpty) return null;
  const others = sources.filter(({ site }) => site !== to);
  const there = sources.find(({ site }) => site === to);
  const maybeFrom = others.filter(({ text }) => text === null).map(({ site }) => site);
  const copiedFrom = others
    .filter((source) => source.text !== null && isCopy(moving, readyText(source), there ? readyText(there) : NOTHING))
    .map(({ site }) => site);
  return copiedFrom.length + maybeFrom.length > 0 ? { copiedFrom, maybeFrom } : null;
}

/** The part of a crossing that the pass doesn't allow. Null if it allows all of it. */
export function notAllowed({ copiedFrom, maybeFrom }: Crossing, to: string, flows: Flow[]): Crossing | null {
  const isAsked = (from: string) => !flows.some((flow) => flow.from === from && flow.to === to);
  const left = { copiedFrom: copiedFrom.filter(isAsked), maybeFrom: maybeFrom.filter(isAsked) };
  return left.copiedFrom.length + left.maybeFrom.length > 0 ? left : null;
}

/** For what is typed into a field. */
export function movingText(text: string): Moving {
  return { isEmpty: text.trim() === "", words: wordsIn(text), wholes: [text] };
}

/** For an address, which can carry text in every part of it. */
export function movingAddress(address: string): Moving {
  const parts = partsOf(address);
  const [, ...rest] = parts;
  const pieces = [...rest.flatMap((part) => part.split(/[/?#&=;]/)), ...rest, rest.join(" ")];
  // One ordinary word, as in /products or ?password=, is in the addresses of many sites. As a value it says more.
  const values = rest.flatMap((part) => Array.from(part.matchAll(/=([^&;#]*)/g), ([, value]) => value!));
  return { isEmpty: false, words: wordsIn(parts.join(" ")), wholes: [...pieces.filter((piece) => wordsIn(piece).length > 1), ...values] };
}

/** What an address says besides the name of its site. */
export function saysMore(address: string): string {
  return partsOf(address).filter((part) => part !== "").join(" ");
}

function partsOf(address: string): string[] {
  const { hostname, username, password, pathname, search, hash } = new URL(address);
  // The end of a host is only the name of the site, and that may be mentioned anywhere. The port is left out as well.
  const host = hostname.split(".").slice(0, -2).join(" ");
  return [host, ...[username, password, pathname, search, hash].map(decode)];
}

/** Whether a link has something in it that the agent wrote before. "written" is null if that isn't known any more. */
export function repeats(link: string, written: string[] | null): boolean {
  if (written === null || link.length > MAX_COMPARED) return true;
  if (written.length === 0) return false;
  const inLink = ready(readableAddress(link));
  return isCopy(movingAddress(link), ready(written.join("\n")), NOTHING) || written.some((text) => isCopy(movingText(text), inLink, NOTHING));
}

/** The site of an address, and any other whose address is written inside it: the first one may send you on. */
export function sitesIn(address: string): string[] {
  const { origin, protocol, pathname, search, hash } = new URL(address);
  if (address.length > MAX_COMPARED) return [origin, ELSEWHERE];
  const parts = [pathname, ...search.split("&"), hash]; // so that "&" ends an address, but not one written as %26
  return [...new Set([origin, ...parts.flatMap(decodings).flatMap((text) => sitesWrittenIn(text, protocol))])];
}

/** Reads a text as a browser reads an address: "\" is "/", line breaks don't count, and what is before an "@" isn't the site. */
function sitesWrittenIn(text: string, protocol: string): string[] {
  const plain = text.replace(/[\t\n\r]/g, "").replaceAll("\\", "/");
  return Array.from(plain.matchAll(/(https?:)\/*|\/{2,}/gi)).flatMap(({ 0: start, 1: scheme, index }) => {
    const [name] = /^[^/?#]*/.exec(plain.slice(index + start.length))!;
    return [name, name.slice(name.lastIndexOf("@") + 1)].flatMap((one) => {
      const site = URL.parse(`${scheme ?? protocol}//${one.split(/\s/)[0]}`); // null if a browser can't go there either
      const isPath = !scheme && !/[.:]/.test(site?.hostname ?? ""); // as in "a//b"
      return site && !isPath ? [site.origin] : [];
    });
  });
}

/** Whether an address is only the site, and says nothing more. */
export function isFrontPage(address: string): boolean {
  return address === `${new URL(address).origin}/` || address === new URL(address).origin;
}

/** The agent's text as you get to see it: every invisible character becomes a "�", because it could carry a message. */
export function shownText(text: string): string {
  // Two of them belong between the letters of some languages, such as Hindi.
  const isHidden = /[[\p{Cf}\p{DI}\u2800]--[\u200C\u200D]]|[\p{Cc}--[\n\r\t]]|(?<!\p{M})[\u200C\u200D]|[\u200C\u200D](?!\p{L})/gv;
  return withoutQuotes(text.replace(isHidden, "�"));
}

/** The address with all its %20 and the like written out, for you to read. */
export function readableAddress(address: string): string {
  return decode(address);
}

/** A text that others are compared with. Making this takes longest, so it is done once for each text. */
type Ready = {
  words: string[];
  known: Set<string>; // the same words
  rows: Set<string>;
  joined: string; // without spaces
  spaced: string;
};
const readySources = new WeakMap<Source, Ready>();
const NOTHING = ready("");

function readyText(source: Source): Ready {
  if (!readySources.has(source)) readySources.set(source, ready(source.text ?? ""));
  return readySources.get(source)!;
}

function ready(text: string): Ready {
  const words = wordsIn(text);
  return { words, known: new Set(words), rows: rowsOf(words), joined: words.join(""), spaced: words.join(" ") };
}

function isCopy({ words, wholes }: Moving, from: Ready, there: Ready): boolean {
  const isWholeCopy = wholes.some((whole) => {
    const parts = wordsIn(whole);
    const text = parts.join("");
    return parts.join(" ").length >= WHOLE_CHARS && from.joined.includes(text) && !there.joined.includes(text);
  });
  if (isWholeCopy) return true;
  if ([...rowsOf(words)].some((row) => from.rows.has(row) && !there.rows.has(row))) return true;

  // Found both ways: "58213" as a part of INV58213, and in "58-213" or "x58213".
  // At the destination only whole words count. Otherwise one very long number there could hide every other one.
  const text = words.join("");
  return (
    words.some((word) => isDigitWord(word) && from.spaced.includes(word) && !there.known.has(word)) ||
    from.words.some((word) => isDigitWord(word) && text.includes(word) && !there.known.has(word))
  );
}

function isDigitWord(word: string): boolean {
  return word.length >= DIGIT_WORD_CHARS && /\p{N}/u.test(word);
}

/** Every four words that follow each other. */
function rowsOf(words: string[]): Set<string> {
  const rows = new Set<string>();
  for (let i = 0; i + WORDS_IN_A_ROW <= words.length; i++) rows.add(words.slice(i, i + WORDS_IN_A_ROW).join(" "));
  return rows;
}

/** Small letters and digits only, without accents, look-alikes and invisible characters. */
function wordsIn(text: string): string[] {
  const plain = text.normalize("NFKD").replace(/[\p{Cf}\p{DI}\u0300-\u036f]/gu, "").toLowerCase();
  return plain.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

/** Undoes %20 and the like, also if it was done several times. */
function decode(text: string): string {
  return decodings(text.replaceAll("+", " ")).at(-1)!;
}

/** The text as it is, and after each time that %20 and the like are undone. */
function decodings(text: string): string[] {
  const all = [text];
  while (all.length <= 10 && /%[0-9a-f]{2}/i.test(all.at(-1)!)) all.push(decodeOnce(all.at(-1)!));
  return all;
}

function decodeOnce(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (codes) => {
    const bytes = Uint8Array.from(codes.slice(1).split("%"), (code) => parseInt(code, 16));
    return new TextDecoder().decode(bytes); // a wrong byte becomes a "�", and the rest stays readable
  });
}

/** Whether a page, after masking, shows signs that you are logged in there: a detail or password of yours, or a way to log out. */
export function showsPrivate({ title, address, items }: Pick<Page, "title" | "address" | "items">): boolean {
  if ([title, address, ...items.flatMap(stringsOf)].some((text) => /\[(?:MY_|PASSWORD\])/.test(text))) return true;
  return items.some((item) => (item.type === "link" || item.type === "button") && isLogOut(item.label));
}
