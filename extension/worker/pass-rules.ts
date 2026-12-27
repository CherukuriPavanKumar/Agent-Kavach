// What a pass allows. Version 1's rules decide first (see click-rules.ts), and a pass can only skip a question they would ask.
// Section 5 of the version 2 design has the reasons.
import type { ClickTarget } from "../content-messages.ts";
import { leadsToPage, type AskReason, type ClickDecision } from "./click-rules.ts";
import { dangersOnButton, readings, type Danger } from "./danger.ts";

/** What you approve. The agent gets these back, so that it knows its limits. */
export type PassTerms = {
  sites: string[]; // each one in full, such as https://shop.example
  logins: string[]; // names
  details: string[]; // labels, such as MY_NAME
  forms: boolean; // send forms without asking
  messages: boolean; // send messages without asking
  minutes: number;
};
export type Pass = PassTerms & {
  id: string;
  session: string; // the agent session it belongs to
  goal: string; // the agent's own words
  started: number;
  ends: number;
  startSites: string[]; // the sites that "forms" and "messages" are for. One added later isn't.
};

export type PassClick = {
  kind: "link" | "button";
  site: string; // of the page or frame it is on. "null" for a frame without a site of its own.
  submitsTo: string | null; // null if it sends no form, or if only the page's script knows
  hasLabel: boolean;
  buttonWords: string;
  around: Danger[];
  message: boolean; // its form has a large text box
};
/** "unasked" says what is now sent without a question, because of the pass. */
export type PassDecision = { ask: false; unasked?: "form" | "message" } | { ask: true; why: AskReason };

const MESSAGE_WORD = /(?<![\p{L}\p{N}])(?:send|post|publish|reply|share|invite)(?![\p{L}\p{N}])/iu;

export function decideInPass(first: ClickDecision, click: PassClick, pass: Pass): PassDecision {
  const [onButton] = dangersOnButton(click.buttonWords);
  if (!first.ask) return onButton && click.kind === "button" ? { ask: true, why: onButton } : { ask: false };

  if (!click.hasLabel) return { ask: true, why: "no_label" };
  const danger = onButton ?? click.around[0];
  if (danger) return { ask: true, why: danger };

  const isMessage = click.message || readings(click.buttonWords).some((text) => MESSAGE_WORD.test(text));
  const isAllowed = isMessage ? pass.messages : pass.forms;
  const isCovered = [click.site, click.submitsTo ?? click.site].every((site) => pass.startSites.includes(site));
  if (!isAllowed || !isCovered) return { ask: true, why: isMessage ? "message" : first.why };
  return { ask: false, unasked: isMessage ? "message" : "form" };
}

/** What the rules need to know about a click, from what the page's script has found. */
export function clickInPass(target: ClickTarget, site: string): PassClick {
  return {
    kind: leadsToPage(target) ? "link" : "button",
    site,
    submitsTo: target.submitsTo,
    hasLabel: /[\p{L}\p{N}]/u.test(target.label),
    buttonWords: `${target.label} · ${target.words}`,
    around: target.around,
    message: target.message,
  };
}

/** What a request needs, or what is added to a pass. */
export type Extra = Partial<Pick<PassTerms, "sites" | "logins" | "details">>;

/** The part of it that the pass doesn't have yet. {} if there is nothing. */
export function missingFrom(pass: Pass, need: Extra): Extra {
  const missing: Extra = {};
  for (const kind of ["sites", "logins", "details"] as const) {
    const names = [...new Set(need[kind])].filter((name) => !pass[kind].includes(name));
    if (names.length > 0) missing[kind] = names;
  }
  return missing;
}

/** What a second request would add. Forms, messages and time are left out: for those, you approve a new pass. */
export function additions(pass: Pass, { sites, logins, details }: PassTerms): Extra {
  return missingFrom(pass, { sites, logins, details });
}
