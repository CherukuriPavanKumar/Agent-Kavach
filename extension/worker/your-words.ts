// Remembers what you typed during your turn, so that it can be hidden wherever a page shows it afterwards.
//
// It keeps no readable copy, only a fingerprint of each text (see fingerprint.ts). To find a text again, the words of a
// page get fingerprints with the same key.
// Someone who could read all of Kavach's memory has the key too, and could try out guesses. A short code would fall.
import { toBase64Url } from "../../shared/bytes.ts";
import { fingerprinter, newKey } from "./fingerprint.ts";
import { lettersOnly, WORD } from "./letters.ts";
import type { Span } from "./patterns.ts";

/** In letters and digits. Hiding a shorter text, such as "yes" or "1", would hide half of a page. */
export const MIN_LETTERS = 4;

export type YourText = {
  tag: string; // the fingerprint of its letters and digits
  start: number; // one byte of the fingerprint of its first letters, so that most of a page can be skipped
  size: number; // how many letters and digits it has
  signs: [number, number]; // how many other signs stand before and after them, as in "!secret#1!"
  field?: string; // where you are still typing it. If you type on, the longer text takes its place.
  number?: number; // of its label, once the agent has seen one
};
export type YourWords = { key: string; texts: YourText[] };

export function emptyWords(): YourWords {
  return { key: newKey(), texts: [] };
}

/** Call this each time that the text in a field changes. "field" is any name for it that no other field has. */
export async function noteYourText(words: YourWords, field: string, text: string): Promise<void> {
  const { tagOf, startOf } = await withKey(words.key);
  const { letters } = lettersOnly(text);
  const last = words.texts.find((one) => one.field === field);
  if (last) {
    const isTypedOn = (await tagOf(letters.slice(0, last.size))) === last.tag;
    if (isTypedOn && last.number === undefined) words.texts.splice(words.texts.indexOf(last), 1);
    else delete last.field; // you deleted, replaced or sent it, so it stays
  }
  if (letters.length < MIN_LETTERS) return;
  const tag = await tagOf(letters);
  const known = words.texts.find((one) => one.tag === tag);
  if (known) return void delete known.field; // typed twice, so it stays, whatever happens to one of the two
  words.texts.push({ tag, start: await startOf(letters), size: letters.length, signs: signsAround(text), field });
}

/** Where a text has something that you typed, as whole words. Two of these can overlap. */
export async function findYourWords({ key, texts }: YourWords, text: string): Promise<(Span & { one: YourText })[]> {
  if (texts.length === 0) return [];
  const { tagOf, startOf } = await withKey(key);
  const page = lettersOnly(text);
  const wordStarts = Array.from({ length: page.letters.length }, (_, at) => at).filter((at) => page.startsWord(at));

  const starts = await forEach(wordStarts.map((at) => page.letters.slice(at, at + MIN_LETTERS)), startOf);
  const maybe = wordStarts.flatMap((at) => {
    const start = starts.get(page.letters.slice(at, at + MIN_LETTERS));
    return texts.filter((one) => one.start === start && at + one.size <= page.letters.length).flatMap((one) => {
      const span = page.wholeWords(at, at + one.size);
      return span ? [{ span, one, letters: page.letters.slice(at, at + one.size) }] : [];
    });
  });
  const tags = await forEach(maybe.map(({ letters }) => letters), tagOf);
  return maybe.filter(({ one, letters }) => tags.get(letters) === one.tag).map(({ span, one }) => ({ ...withSigns(text, span, one), one }));
}

/** Works something out once for each different text. */
async function forEach<T>(texts: string[], work: (text: string) => Promise<T>): Promise<Map<string, T>> {
  return new Map(await Promise.all([...new Set(texts)].map(async (text) => [text, await work(text)] as const)));
}

async function withKey(key: string) {
  const sign = await fingerprinter(key);
  return {
    tagOf: async (letters: string) => toBase64Url(await sign(`text ${letters}`)),
    startOf: async (letters: string) => (await sign(`start ${letters.slice(0, MIN_LETTERS)}`))[0]!,
  };
}

// ---- The signs around it, such as the last one of a password ----

const SIGN = /[^\s\p{L}\p{N}\p{M}\p{Co}\u2060]/u; // the last two are Kavach's own marks in a text

function signsAround(text: string): [number, number] {
  const signs = Array.from(text.trim());
  const first = signs.findIndex((sign) => WORD.test(sign));
  return [first, signs.length - 1 - signs.findLastIndex((sign) => WORD.test(sign))];
}

function withSigns(text: string, { start, end }: Span, { signs: [before, after] }: YourText): Span {
  for (let i = 0; i < before && SIGN.test(text.charAt(start - 1)); i++) start--;
  for (let i = 0; i < after && SIGN.test(text.charAt(end)); i++) end++;
  return { start, end };
}
