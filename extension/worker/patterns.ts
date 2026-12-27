// Finds text that is probably private from its shape alone: emails, phone numbers, cards and codes.

export type PatternKind = "EMAIL" | "PHONE" | "CARD" | "CODE";
export type Span = { start: number; end: number };
export type Pattern = Span & { kind: PatternKind };

// The length limits keep a very long page from taking very long.
const EMAIL = /[\p{L}\p{N}._%+'-]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.)+[\p{L}\p{N}-]{2,63}/gu;
const CODE = /[A-Za-z0-9_\-+/=]{20,}/g;
// Digits with up to three spaces, dots, dashes or brackets between them, as in "+91 (40) 2345-6789".
const NUMBER = /\+?\(?\d(?:[ \u00a0\u2009\u202f().-]{0,3}\d)*/g;
// 2026-12-26, 26.12.2026 and 12-26-2026. Next to a time, one would look like a phone number.
const DATE = /(?<!\d)(?:(?:19|20)\d\d([-.])[0-3]?\d\1[0-3]?\d|[0-3]?\d([-.])[0-3]?\d\2(?:19|20)\d\d)(?!\d)/g;

// Written numbers have few groups: "4242 4242 4242 4242 123", "+33 6 12 34 56 78". A list of numbers has many.
const CARD_GROUPS = 5;
const PHONE_GROUPS = 7;

/** Everything found, in order, without overlaps. */
export function findPatterns(text: string): Pattern[] {
  const found: Pattern[] = [];
  let rest = text; // what has been found is blanked out, so that nothing is found twice
  const find = (kind: PatternKind, search: (text: string) => Span[]) => {
    const spans = search(rest);
    found.push(...spans.map((span) => ({ kind, ...span })));
    rest = blank(rest, spans);
  };
  find("EMAIL", (text) => matches(text, EMAIL));
  find("CODE", findCodes); // before numbers, because a code can have a phone number inside it
  find("CARD", findCards); // before phones, because part of a card looks like a phone number
  rest = blank(rest, matches(rest, DATE));
  find("PHONE", findPhones);
  return found.sort((a, b) => a.start - b.start);
}

function findCodes(text: string): Span[] {
  return matches(text, CODE).filter(({ start, end }) => {
    const code = text.slice(start, end);
    return /[A-Za-z]/.test(code) && /\d/.test(code); // so not just a long word
  });
}

/** Looks for 13 to 19 digits with a correct check digit, even with other numbers beside them. */
function findCards(text: string): Span[] {
  const cards: Span[] = [];
  for (const { groups } of numbers(text)) {
    for (let first = 0; first < groups.length; first++) {
      let digits = "";
      let last = -1;
      for (let i = first; i < groups.length && i < first + CARD_GROUPS && digits.length + groups[i]!.digits.length <= 19; i++) {
        digits += groups[i]!.digits;
        if (digits.length >= 13 && hasCheckDigit(digits)) last = i;
      }
      if (last === -1) continue;
      cards.push({ start: groups[first]!.start, end: groups[last]!.end });
      first = last;
    }
  }
  return cards;
}

/** Looks for 10 to 15 digits, or 8 to 15 after a plus sign. */
function findPhones(text: string): Span[] {
  const phones: Span[] = [];
  for (const { start, groups } of numbers(text)) {
    if (/\p{L}/u.test(text.charAt(start - 1))) continue; // such as the order number OD9876543210
    const international = text[start] === "+";

    let first = 0;
    while (first < groups.length) {
      const needed = international && first === 0 ? 8 : 10;
      let last = groups.length - 1;
      if (count(groups, first, last) > 15) {
        // More than one number in a row: take only as many groups as one of them needs.
        last = first;
        while (count(groups, first, last) < needed) last++;
      }
      const digits = count(groups, first, last);
      if (digits >= needed && digits <= 15 && last - first < PHONE_GROUPS) {
        phones.push({ start: first === 0 ? start : groups[first]!.start, end: groups[last]!.end });
      }
      first = last + 1;
    }
  }
  return phones;
}

type Group = Span & { digits: string };

/** Each number in the text, with its groups of digits. "98765 43210" has two. */
function numbers(text: string): { start: number; groups: Group[] }[] {
  return matches(text, NUMBER).map(({ start, end }) => {
    const groups = matches(text.slice(start, end), /\d+/g).map((group) => ({
      start: start + group.start,
      end: start + group.end,
      digits: text.slice(start + group.start, start + group.end),
    }));
    return { start, groups };
  });
}

/** How many digits these groups have together. Stops early, as more than 15 is always too many. */
function count(groups: Group[], first: number, last: number): number {
  let digits = 0;
  for (let i = first; i <= last && digits <= 15; i++) digits += groups[i]!.digits.length;
  return digits;
}

/** The Luhn check. Every card number passes it, and nine out of ten other numbers don't. */
function hasCheckDigit(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    const doubled = i % 2 === 1 ? digit * 2 : digit; // every second digit, from the right
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}

function matches(text: string, pattern: RegExp): Span[] {
  return Array.from(text.matchAll(pattern), (match) => ({ start: match.index, end: match.index + match[0].length }));
}

/** Overwrites the spans with a character that is in none of the patterns. Positions stay the same. */
function blank(text: string, spans: Span[]): string {
  let result = "";
  let at = 0;
  for (const { start, end } of spans) {
    result += text.slice(at, start) + "|".repeat(end - start);
    at = end;
  }
  return result + text.slice(at);
}
