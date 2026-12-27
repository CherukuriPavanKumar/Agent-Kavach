// Decides whether you must say yes before a click. The rules are in section 10 of the design.

import { EDGE } from "../content-messages.ts";

export type ClickFacts = {
  kind: "link" | "button";
  label: string; // as the agent sees it, but not masked
  words: string; // everything written on it, also what only screen readers get
  goesTo: string | null; // the address of the link, or of the form it would send
  submits: boolean; // whether it sends a form
  formWords: string; // that form's headings
  pageWords: string; // for a form with a password: the page's title, and the headings above the form
  plainSearch: boolean;
  kavachLogin: boolean; // it submits a login that Kavach has just filled
};
export type AskReason = "risky_word" | "submits_form" | "no_label";
export type ClickDecision = { ask: false } | { ask: true; why: AskReason };

const RISKY =
  "pay|buy|purchase|order|checkout|subscribe|unsubscribe|donate|transfer|send|post|publish|reply|" +
  "share|invite|delete|remove|deactivate|save|submit|confirm";
// Whole words only, so "Postcode" doesn't count as "post".
const riskyWord = new RegExp(`(?<![\\p{L}\\p{N}])(${RISKY})(?![\\p{L}\\p{N}])`, "giu");
const startsRisky = new RegExp(`^[^\\p{L}\\p{N}]*(${RISKY})(?![\\p{L}\\p{N}])`, "iu");

// On a page with one of these in its title or headings, a password allows something more than logging in.
// It is a shorter list, because "Post", "Order" and "Share" are in the names of many sites.
const riskyPage =
  /(?<![\p{L}\p{N}])(delet(e|ing|ion)|remov(e|ing|al)|deactivat(e|ing|ion)|clos(e|ing|ure)|transfer|pay|payment|confirm|unsubscribe)(?![\p{L}\p{N}])/iu;

export function decideClick(facts: ClickFacts): ClickDecision {
  const texts = [facts.label, facts.words].flatMap(readings);
  const formTexts = facts.submits ? readings(facts.formWords) : [];

  if (facts.kavachLogin) {
    // "Submit" is a normal word on a login. Any other risky word means the form does something more,
    // such as asking for the password again before deleting the account.
    const others = [...texts, ...formTexts].flatMap(riskyWords).filter((word) => word !== "submit");
    return others.length > 0 || readings(facts.pageWords).some((text) => riskyPage.test(text)) ? { ask: true, why: "risky_word" } : { ask: false };
  }
  // A link that leads nowhere runs a script when it is clicked, so it gets the rules for a button.
  const isLink = facts.kind === "link" && facts.goesTo !== null && !/^\s*(#?\s*$|javascript:)/i.test(facts.goesTo);
  const risky = isLink
    ? texts.some((text) => startsRisky.test(text))
    : [...texts, ...formTexts].some((text) => riskyWords(text).length > 0);
  if (risky) return { ask: true, why: "risky_word" };
  if (facts.submits && !facts.plainSearch) return { ask: true, why: "submits_form" };
  if (facts.kind === "button" && !texts.some((text) => /[\p{L}\p{N}]/u.test(text))) return { ask: true, why: "no_label" };
  return { ask: false };
}

function riskyWords(text: string): string[] {
  return Array.from(text.matchAll(riskyWord), ([word]) => word.toLowerCase());
}

/** A text without look-alike letters and invisible characters. Where two elements touch, it is read both ways. */
function readings(text: string): string[] {
  const plain = text.normalize("NFKC");
  return [plain, plain.replaceAll(EDGE, " ")].map((one) => one.replace(/\p{Cf}/gu, ""));
}
