// Decides whether you must say yes before a click. The rules are in section 10 of the design.

export type ClickFacts = {
  kind: "link" | "button";
  label: string; // as the agent sees it, but not masked
  words: string; // everything written on it, also what only screen readers get
  submits: boolean; // whether it sends a form
  formWords: string; // that form's headings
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

export function decideClick(facts: ClickFacts): ClickDecision {
  const texts = [facts.label, facts.words].map(plain);
  const formWords = facts.submits ? plain(facts.formWords) : "";

  if (facts.kavachLogin) {
    // "Submit" is a normal word on a login. Any other risky word means the form does something more,
    // such as asking for the password again before deleting the account.
    const others = [...texts, formWords].flatMap(riskyWords).filter((word) => word !== "submit");
    return others.length > 0 ? { ask: true, why: "risky_word" } : { ask: false };
  }
  const risky =
    facts.kind === "link"
      ? texts.some((text) => startsRisky.test(text)) || riskyWords(formWords).length > 0
      : [...texts, formWords].some((text) => riskyWords(text).length > 0);
  if (risky) return { ask: true, why: "risky_word" };
  if (facts.submits && !facts.plainSearch) return { ask: true, why: "submits_form" };
  if (facts.kind === "button" && !texts.some((text) => /[\p{L}\p{N}]/u.test(text))) return { ask: true, why: "no_label" };
  return { ask: false };
}

function riskyWords(text: string): string[] {
  return Array.from(text.matchAll(riskyWord), ([word]) => word.toLowerCase());
}

/** Without look-alike letters, and without invisible characters that could split a word. */
function plain(text: string): string {
  return text.normalize("NFKC").replace(/\p{Cf}/gu, "");
}
