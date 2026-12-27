// Hides private values in everything the agent gets. Nothing from a page may leave without this.
//
// All the texts of a page are joined into one, so that a name split over two of them is still found.
// A found value is first replaced by a placeholder, made of "private use" characters: ones that have no
// meaning, and that are removed from the page's own text beforehand. The placeholders become labels only
// at the very end, so a later step can't mistake Kavach's own labels for the page's text.
import type { Page, PageItem } from "../../shared/messages.ts";
import { labelFor, LABEL, noteDetail, VAULT_REFERENCE, type LabelBook } from "./labels.ts";
import { findPatterns, type Span } from "./patterns.ts";
import type { Detail } from "./vault.ts";

export type MaskInput = { passwords: string[]; details: Detail[]; book: LabelBook };

const TEXT_END = "\uE001"; // stands between two joined texts
const PLACEHOLDER = /\uE000([\uE100-\uE1FF])([\uE200-\uE2FF])/g; // two characters that make one number

// Private use characters, and ones that nobody can see but that would split up a value.
const REMOVED = /[\uE000-\uF8FF\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

/** Masks texts that follow each other on one site. Gives back as many as it was given. */
export function maskTexts(texts: string[], site: string, { passwords, details, book }: MaskInput): string[] {
  if (texts.length === 0) return [];
  const labels = createPlaceholders();
  let text = texts.map((one) => one.replace(REMOVED, "")).join(TEXT_END);

  text = hidePasswords(text, passwords, labels.add("PASSWORD"));
  text = changeImitations(text);
  text = replaceSpans(
    text,
    findDetails(text, details).map(({ detail, value, ...span }) => {
      noteDetail(book, detail.label, value, site);
      return { ...span, by: labels.add(detail.label) };
    }),
  );
  text = replaceSpans(
    text,
    findPatterns(text).map(({ kind, start, end }) => {
      return { start, end, by: labels.add(labelFor(book, kind, text.slice(start, end), site)) };
    }),
  );
  return labels.fillIn(text).split(TEXT_END);
}

/** Keeps an address's shape, but hides every value in it. */
export function maskAddress(address: string, input: MaskInput): string {
  const url = new URL(address);
  const segments = url.pathname.split("/").map((segment) => segment.split(";")); // a;session=1 has a value too
  const query = url.search.slice(1).split("&").filter((part) => part !== "").map((part) => part.split("="));

  // Mask the readable form of every name in it. One that has nothing to hide stays as it was written.
  const names = [url.host, ...segments.map(([name]) => name!), ...query.map(([name]) => name!)];
  const readable = names.map(decode);
  const masked = maskTexts(readable, url.origin, input).map((name, i) => (name === readable[i] ? names[i]! : name));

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
export function maskPage(page: Page, input: MaskInput): Page {
  const pageSite = new URL(page.address).origin;
  const siteOf = (item: PageItem) => item.frame ?? pageSite;

  // Each site's texts are masked together, so a value is remembered under the site that showed it.
  const bySite = new Map<string, string[]>([[pageSite, [page.title]]]);
  for (const item of page.items) {
    if (!bySite.has(siteOf(item))) bySite.set(siteOf(item), []);
    bySite.get(siteOf(item))!.push(...stringsOf(item));
  }
  const masked = new Map([...bySite].map(([site, texts]) => [site, maskTexts(texts, site, input).values()]));
  const next = (site: string) => masked.get(site)!.next().value!;

  return {
    ...page,
    address: maskAddress(page.address, input),
    title: next(pageSite),
    items: page.items
      .map((item) => {
        const changed = replaceStrings(item, () => next(siteOf(item)));
        return item.frame ? { ...changed, frame: maskFrame(item.frame, input) } : changed;
      })
      .filter((item) => item.type !== "text" || item.text !== ""),
  };
}

/** A frame is written as its site only, without the "/" that an address ends with. */
function maskFrame(site: string, input: MaskInput): string {
  return URL.canParse(site) ? maskAddress(site, input).replace(/\/$/, "") : site;
}

/** The strings in an item that come from the website, in the order replaceStrings asks for them. */
function stringsOf(item: PageItem): string[] {
  const strings: string[] = [];
  replaceStrings(item, (text) => {
    strings.push(text);
    return text;
  });
  return strings;
}

function replaceStrings(item: PageItem, replace: (text: string) => string): PageItem {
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

function hidePasswords(text: string, passwords: string[], placeholder: string): string {
  const cleaned = passwords
    .map((password) => password.replace(REMOVED, ""))
    .filter((password) => password.trim() !== "")
    .sort((a, b) => b.length - a.length); // longest first, in case one is part of another
  if (cleaned.length === 0) return text;
  // Ignores case, because a page can show text in capitals.
  return text.replace(new RegExp(cleaned.map((password) => RegExp.escape(password)).join("|"), "giu"), placeholder);
}

/** Changes the brackets of page text that looks like a label or a vault reference. */
function changeImitations(text: string): string {
  return text
    .replace(new RegExp(LABEL, "g"), "($1)")
    .replace(new RegExp(`${VAULT_REFERENCE.source}[^{}]*\\}\\}`, "gi"), (found) => `((${found.slice(2, -2)}))`);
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

  // In anil.sharma@mail.example, hiding only "sharma" would show the rest. Leave it to the patterns.
  const wider = findPatterns(text).filter(({ kind }) => kind === "EMAIL" || kind === "CODE");
  let i = 0; // both lists are in order, so each is walked once
  return found
    .sort((a, b) => a.start - b.start)
    .filter(({ start, end }) => {
      while (i < wider.length && wider[i]!.end <= start) i++;
      const around = wider[i];
      const inside = around && around.start <= start && end <= around.end;
      return !inside || around.end - around.start === end - start;
    });
}

const WORD = /[\p{L}\p{N}\p{M}]/u; // letters, digits, and signs that belong to a letter
const ACCENT = /[\u0300-\u036f]/;

/** A copy with only small letters and digits, without accents, that remembers where each one came from. */
function lettersOnly(text: string) {
  let letters = "";
  const starts: number[] = []; // for each letter in the copy, where its character starts in the text
  const ends: number[] = [];
  let at = 0;
  for (const character of text) {
    // NFKD splits a letter from its accent, and turns look-alikes such as a wide "Ａ" into plain ones.
    for (const part of character.normalize("NFKD").toLowerCase()) {
      if (!WORD.test(part) || ACCENT.test(part)) continue;
      letters += part;
      for (let i = 0; i < part.length; i++) {
        starts.push(at);
        ends.push(at + character.length);
      }
    }
    at += character.length;
  }

  /** Where letters "from" up to "to" are in the text, or null if they start or end inside a word. */
  function wholeWords(from: number, to: number): Span | null {
    const start = starts[from]!;
    let end = ends[to - 1]!;
    if (starts[from - 1] === start || starts[to] === starts[to - 1]) return null; // half a character
    while (ACCENT.test(text.charAt(end))) end++;
    return WORD.test(text.charAt(start - 1)) || WORD.test(text.charAt(end)) ? null : { start, end };
  }

  return { letters, wholeWords };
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
  try {
    const decoded = decodeURIComponent(text);
    return decoded === text ? text : decode(decoded);
  } catch {
    return text; // not valid percent-encoding
  }
}
