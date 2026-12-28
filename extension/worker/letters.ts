// Compares texts by their letters and digits only, so that case, spacing, punctuation and accents don't matter.
import type { Span } from "./patterns.ts";

export const WORD = /[\p{L}\p{N}\p{M}]/u; // letters, digits, and signs that belong to a letter
const ACCENT = /[\u0300-\u036f]/;

/** A copy with only small letters and digits, without accents, that remembers where each one came from. */
export function lettersOnly(text: string) {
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

  /** Whether a word starts at this letter. */
  function startsWord(at: number): boolean {
    return !WORD.test(text.charAt(starts[at]! - 1)) && starts[at - 1] !== starts[at];
  }

  return { letters, wholeWords, startsWord };
}
