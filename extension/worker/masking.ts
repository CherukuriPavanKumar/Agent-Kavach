// Hides private values in everything the agent gets. Nothing from a page may leave without this.
//
// All the texts of a page are joined into one, so that a name split over two of them is still found.
// A found value is first replaced by a placeholder, made of "private use" characters: ones that have no
// meaning, and that are removed from the page's own text beforehand. The placeholders become labels only
// at the very end, so a later step can't mistake Kavach's own labels for the page's text.
import { EDGE } from "../content-messages.ts";
import { labelFor, labelForYours, LABEL, noteDetail, VAULT_REFERENCE, type LabelBook } from "./labels.ts";
import { lettersOnly } from "./letters.ts";
import type { MarkedItem, MarkedPage } from "./marks.ts";
import { findPatterns, type Pattern, type Span } from "./patterns.ts";
import { originOfFrame } from "./sandbox.ts";
import type { Detail } from "./vault.ts";
import { findYourWords, type YourText, type YourWords } from "./your-words.ts";

/** "yours" is what you typed during your turn. */
export type MaskInput = { passwords: string[]; details: Detail[]; yours: YourWords; book: LabelBook };

const TEXT_END = "\uE001"; // stands between two joined texts
const PLACEHOLDER = /\uE000([\uE100-\uE1FF])([\uE200-\uE2FF])/g; // two characters that make one number

// Private use characters, and ones that nobody can see but that would split up a value or carry a hidden message.
const REMOVED =
  /[\uE000-\uF8FF\u00AD\u200B\u200E\u200F\u202A-\u202E\u2061-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E01EF}]/gu;

/** Masks texts that follow each other on one site. Gives back as many as it was given. */
export async function maskTexts(texts: string[], site: string, input: MaskInput): Promise<string[]> {
  if (texts.length === 0) return [];
  const { passwords, details, book } = input;
  const labels = createPlaceholders();
  let text = texts.map((one) => one.replace(REMOVED, "")).join(TEXT_END);

  // First, because the next steps would replace a part of it, and then the rest wouldn't be found.
  text = replaceSpans(text, (await findYours(text, input)).map(({ one, ...span }) => ({ ...span, by: labels.add(labelForYours(book, one)) })));

  const password = labels.add("PASSWORD");
  text = replaceSpans(text, ignoringEdges(text, (text) => findPasswords(text, passwords)).map((span) => ({ ...span, by: password })));
  text = replaceSpans(text, ignoringEdges(text, findImitations));
  text = replaceSpans(
    text,
    findDetails(text, details).map(({ detail, value, ...span }) => {
      noteDetail(book, detail.label, value, site);
      return { ...span, by: labels.add(detail.label) };
    }),
  );
  const hidePatterns = (found: Pattern[]) => {
    const spans = found.map(({ kind, start, end }) => {
      const value = text.slice(start, end).replaceAll(EDGE, "");
      return { start, end, by: labels.add(labelFor(book, kind, value, site)) };
    });
    text = replaceSpans(text, spans);
  };
  hidePatterns(ignoringEdges(text, findPatterns)); // one that runs over the edge of an element
  if (text.includes(EDGE)) hidePatterns(findPatterns(text)); // one that starts or ends at such an edge
  return labels.fillIn(text).replaceAll(EDGE, "").split(TEXT_END);
}

/** For a text of the agent itself, which Kavach remembers. Nothing else in it is hidden. */
export function hidePasswords(text: string, passwords: string[]): string {
  const asWritten = passwords.flatMap((password) => [password, password.replaceAll("+", " "), encodeURIComponent(password)]);
  return replaceSpans(text, findPasswords(text, asWritten).map((span) => ({ ...span, by: "[PASSWORD]" })));
}

/** Keeps an address's shape, but hides every value in it. */
export async function maskAddress(address: string, input: MaskInput): Promise<string> {
  if (address === "") return ""; // not a web page
  const url = new URL(address);
  const segments = url.pathname.split("/").map((segment) => segment.split(";")); // a;session=1 has a value too
  const query = url.search.slice(1).split("&").filter((part) => part !== "").map((part) => part.split("="));

  // Mask the readable form of every name in it. One that has nothing to hide stays as it was written.
  const names = [url.host, ...segments.map(([name]) => name!), ...query.map(([name]) => name!)];
  const readable = names.map(decode);
  const masked = (await maskTexts(readable, url.origin, input)).map((name, i) => (name === readable[i] ? names[i]! : name));

  const host = masked.shift()!;
  const path = segments.map(([, ...values]) => {
    return [masked.shift()!, ...values.map((value) => `${value.split("=")[0]}=[HIDDEN]`)].join(";");
  });
  const search = query.map((parts) => {
    const name = masked.shift()!;
    return parts.length > 1 ? `${name}=[HIDDEN]` : "[HIDDEN]"; // without a "=", it is all value
  });
  return `${url.protocol}//${host}${path.join("/")}${search.length > 0 ? `?${search.join("&")}` : ""}${url.hash ? "#[HIDDEN]" : ""}`;
}

/** Masks every string on the page that comes from the website. */
export async function maskPage(page: MarkedPage, input: MaskInput): Promise<MarkedPage> {
  const pageSite = new URL(page.address).origin;
  const siteOf = (item: MarkedItem) => (item.frame ? originOfFrame(item.frame) : pageSite);

  // Each site's texts are masked together, so a value is remembered under the site that showed it.
  const bySite = new Map<string, string[]>([[pageSite, [page.title]]]);
  for (const item of page.items) {
    if (!bySite.has(siteOf(item))) bySite.set(siteOf(item), []);
    bySite.get(siteOf(item))!.push(...stringsOf(item));
  }
  const masked = new Map<string, Iterator<string>>();
  for (const [site, texts] of bySite) masked.set(site, (await maskTexts(texts, site, input)).values());
  const address = await maskAddress(page.address, input);
  const tabs = [];
  for (const tab of page.tabs ?? []) tabs.push({ ...tab, address: await maskAddress(tab.address, input) });
  const frames = new Map<string, string>();
  for (const { frame } of page.items) if (frame && !frames.has(frame)) frames.set(frame, await maskFrame(frame, input));
  const next = (site: string) => masked.get(site)!.next().value!;

  return {
    ...page,
    address,
    title: next(pageSite),
    ...(page.tabs && { tabs }),
    items: page.items
      .map((item) => {
        const changed = replaceStrings(item, () => next(siteOf(item)));
        return item.frame ? { ...changed, frame: frames.get(item.frame)! } : changed;
      })
      .filter((item) => item.type !== "text" || item.text !== ""),
  };
}

/** A frame is written as its site only, without the "/" that an address ends with. */
async function maskFrame(site: string, input: MaskInput): Promise<string> {
  return URL.canParse(site) ? (await maskAddress(site, input)).replace(/\/$/, "") : site;
}

/** The strings in an item that come from the website, in the order replaceStrings asks for them. */
export function stringsOf(item: MarkedItem): string[] {
  const strings: string[] = [];
  replaceStrings(item, (text) => {
    strings.push(text);
    return text;
  });
  return strings;
}

function replaceStrings(item: MarkedItem, replace: (text: string) => string): MarkedItem {
  switch (item.type) {
    case "text":
    case "image":
      return { ...item, text: replace(item.text) };
    case "choice":
      return { ...item, label: replace(item.label), selected: replace(item.selected), options: item.options.map(replace) };
    default:
      return { ...item, label: replace(item.label) };
  }
}

// ---- The steps of maskTexts ----

/** Finds something as if the edges of elements weren't there. */
function ignoringEdges<T extends Span>(text: string, find: (text: string) => T[]): T[] {
  if (!text.includes(EDGE)) return find(text);
  const places: number[] = []; // for each character that is left, where it was
  for (let i = 0; i < text.length; i++) if (text[i] !== EDGE) places.push(i);
  return find(text.replaceAll(EDGE, "")).map((span) => {
    return { ...span, start: places[span.start]!, end: places[span.end - 1]! + 1 };
  });
}

function findPasswords(text: string, passwords: string[]): Span[] {
  const cleaned = passwords
    .map((password) => password.replace(REMOVED, "").replaceAll(EDGE, "").trim())
    .filter((password) => password !== "")
    .sort((a, b) => b.length - a.length); // longest first, in case one is part of another
  if (cleaned.length === 0) return [];
  // Ignores case, because a page can show text in capitals.
  // Any amount of space matches any other, because the page's own spaces were tidied.
  const patterns = cleaned.map((password) => password.split(/\s+/).map((part) => RegExp.escape(part)).join("\\s+"));
  return spansOf(text, new RegExp(patterns.join("|"), "giu"));
}

/** The brackets of page text that looks like a label or a vault reference, and what to write instead. */
function findImitations(text: string): (Span & { by: string })[] {
  const brackets = (found: Span[], open: string, close: string) =>
    found.flatMap(({ start, end }) => [
      { start, end: start + open.length, by: open },
      { start: end - close.length, end, by: close },
    ]);
  return [
    ...brackets(spansOf(text, new RegExp(LABEL, "g")), "(", ")"),
    ...brackets(spansOf(text, new RegExp(`${VAULT_REFERENCE.source}[^{}]*\\}\\}`, "gi")), "((", "))"),
  ].sort((a, b) => a.start - b.start);
}

function spansOf(text: string, pattern: RegExp): Span[] {
  return Array.from(text.matchAll(pattern), ({ index, 0: found }) => ({ start: index, end: index + found.length }));
}

type FoundYours = Span & { one: YourText };

/**
 * Finds what you typed during your turn. Where it overlaps something else to hide, all of both is hidden: under your
 * label, or under the other one if that covers what you typed anyway.
 */
async function findYours(text: string, { passwords, details, yours }: MaskInput): Promise<FoundYours[]> {
  const mine = await findYourWords(yours, text);
  if (mine.length === 0) return [];
  const saved = [...ignoringEdges(text, (text) => findPasswords(text, passwords)), ...findDetails(text, details)];
  const patterns = [...ignoringEdges(text, findPatterns), ...findPatterns(text)];

  const found: FoundYours[] = [];
  for (const { start, end, spans } of overlapping([...saved, ...patterns, ...mine])) {
    const covers = (all: Span[]) => all.some((span) => spans.includes(span) && span.start === start && span.end === end);
    const [longest] = mine.filter((span) => spans.includes(span)).sort((a, b) => b.end - b.start - (a.end - a.start));
    // A pattern's value is remembered with its label, so what is exactly yours doesn't become one.
    if (longest && !covers(saved) && (covers(mine) || !covers(patterns))) found.push({ start, end, one: longest.one });
  }
  return found;
}

/** Puts spans that overlap together, in order. */
function overlapping(all: Span[]): (Span & { spans: Span[] })[] {
  const groups: (Span & { spans: Span[] })[] = [];
  for (const span of all.sort((a, b) => a.start - b.start)) {
    const last = groups.at(-1);
    if (last && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
      last.spans.push(span);
    } else {
      groups.push({ start: span.start, end: span.end, spans: [span] });
    }
  }
  return groups;
}

type FoundDetail = Span & { detail: Detail; value: string };

/** Finds the user's own details, whatever their case, spacing and punctuation. */
function findDetails(text: string, details: Detail[]): FoundDetail[] {
  const page = lettersOnly(text);
  const found: FoundDetail[] = [];
  const taken = new Uint8Array(page.letters.length);

  const values = details
    .flatMap((detail) => detail.values.map((value) => ({ detail, value, letters: lettersOnly(value).letters })))
    .filter(({ letters }) => letters !== "")
    .sort((a, b) => b.letters.length - a.letters.length); // longest first, so a full name beats a first name
  for (const { detail, value, letters } of values) {
    let at = page.letters.indexOf(letters);
    while (at !== -1) {
      const next = at + letters.length;
      const span = page.wholeWords(at, next);
      if (span && !taken.subarray(at, next).includes(1)) {
        found.push({ ...span, detail, value });
        taken.fill(1, at, next);
      }
      at = page.letters.indexOf(letters, span ? next : at + 1);
    }
  }

  found.sort((a, b) => a.start - b.start);
  const covered = coveredByPattern(text, found);
  return found.filter((one) => !covered.has(one));
}

/** In anil.sharma@mail.example, hiding only "sharma" would show the rest. These are left to the patterns. */
function coveredByPattern(text: string, found: FoundDetail[]): Set<FoundDetail> {
  const covered = new Set<FoundDetail>();
  const wholeEmails = new Map(findPatterns(text).map(({ start, end }) => [start, end])); // these stop at an edge
  let i = 0; // both lists are in order, so each is walked once
  for (const pattern of ignoringEdges(text, findPatterns)) {
    if (pattern.kind !== "EMAIL" && pattern.kind !== "CODE") continue;
    const inside: FoundDetail[] = [];
    while (i < found.length && found[i]!.start < pattern.end) {
      const one = found[i++]!;
      if (one.start >= pattern.start && one.end <= pattern.end) inside.push(one);
    }
    const isWhole = inside.some(({ start, end }) => start === pattern.start && end === pattern.end);
    // Here your email only touches other words, as in <b>Priya</b><i>priya@example.com</i>. Those stand on their own.
    const onlyTouches = inside.some(({ start, end, detail }) => detail.kind === "EMAIL" && wholeEmails.get(start) === end);
    if (!isWhole && !onlyTouches) inside.forEach((one) => covered.add(one));
  }
  return covered;
}

// ---- Placeholders ----

function createPlaceholders() {
  const labels: string[] = [];
  const numbers = new Map<string, number>();
  return {
    /** The placeholder that will become this label. */
    add(label: string): string {
      const number = numbers.get(label) ?? labels.push(label) - 1;
      numbers.set(label, number);
      return `\uE000${String.fromCharCode(0xe100 + (number >> 8), 0xe200 + (number & 0xff))}`;
    },
    fillIn(text: string): string {
      return text.replace(PLACEHOLDER, (_, high: string, low: string) => {
        const number = ((high.charCodeAt(0) - 0xe100) << 8) + (low.charCodeAt(0) - 0xe200);
        return `[${labels[number]}]`;
      });
    },
  };
}

/** Puts each replacement where its span starts. The spans must be in order. */
function replaceSpans(text: string, spans: (Span & { by: string })[]): string {
  let result = "";
  let at = 0;
  for (const { start, end, by } of spans) {
    // A span can run over several texts. Keep their ends, so that there are still as many texts.
    const textEnds = text.slice(start, end).replaceAll(/[^\uE001]/g, "");
    result += text.slice(at, start) + by + textEnds;
    at = end;
  }
  return result + text.slice(at);
}

/** Turns %40 into @, again and again until nothing changes, because some addresses are encoded twice. */
function decode(text: string): string {
  const decoded = text.replace(/(?:%[0-9a-f]{2})+/gi, (codes) => {
    try {
      return decodeURIComponent(codes);
    } catch {
      // Not valid as a whole. Plain letters and signs can still be read one by one.
      return codes.replace(/%[0-7][0-9a-f]/gi, (code) => decodeURIComponent(code));
    }
  });
  return decoded === text ? text : decode(decoded);
}
