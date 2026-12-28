// What a pass allows. Version 1's rules decide first (see click-rules.ts), and a pass can only skip a question they would ask.
// Section 5 of the version 2 design has the reasons.
import type { Flow, PassTerms } from "../../shared/messages.ts";
import type { ClickTarget } from "../content-messages.ts";
import { leadsToPage, type AskReason, type ClickDecision } from "./click-rules.ts";
import { dangersOnButton, readings, type Danger } from "./danger.ts";

export type Pass = PassTerms & {
  id: string;
  session: string; // the agent session it belongs to
  goal: string; // the agent's own words
  started: number;
  ends: number;
  startSites: string[]; // the sites that "forms" and "messages" are for. One added later isn't.
  withheld: Spot[]; // details that you unticked for a site when you added it
};

/** One of your details on one site. */
export type Spot = { label: string; site: string };

export type PassClick = {
  kind: "link" | "button";
  site: string; // of the page or frame it is on. "null" for a frame without a site of its own.
  submitsTo: string | null; // null if there is no form around it. Then only the page's script knows.
  inFrame: boolean;
  hasLabel: boolean;
  buttonWords: string;
  around: Danger[];
  message: boolean; // its form has a large text box
};
/**
 * "unasked" says what is now sent without a question, because of the pass.
 * "ordinary" is for a form that only asks because the pass doesn't allow forms. If you allow them, it wouldn't.
 */
export type PassDecision = { ask: false; unasked?: "form" | "message" } | { ask: true; why: AskReason; ordinary?: true };

const MESSAGE_WORD = /(?<![\p{L}\p{N}])(?:send|post|publish|reply|share|invite)(?![\p{L}\p{N}])/iu;

export function decideInPass(first: ClickDecision, click: PassClick, pass: Pass): PassDecision {
  const [onButton] = dangersOnButton(click.buttonWords);
  if (!first.ask) return onButton && click.kind === "button" ? { ask: true, why: onButton } : { ask: false };

  if (!click.hasLabel) return { ask: true, why: "no_label" };
  const danger = onButton ?? click.around[0];
  if (danger) return { ask: true, why: danger };

  const isMessage = click.message || readings(click.buttonWords).some((text) => MESSAGE_WORD.test(text));
  const isAllowed = isMessage ? pass.messages : pass.forms;
  // The page around a frame could say what the form in it really does, and the frame can't see that. So it always asks.
  const isCovered = !click.inFrame && [click.site, click.submitsTo ?? click.site].every((site) => pass.startSites.includes(site));
  if (isCovered && !isMessage && !isAllowed) return { ask: true, why: first.why, ordinary: true };
  if (!isAllowed || !isCovered) return { ask: true, why: isMessage ? "message" : first.why };
  return { ask: false, unasked: isMessage ? "message" : "form" };
}

/** What the rules need to know about a click, from what the page's script has found. */
export function clickInPass(target: ClickTarget, place: { site: string; inFrame: boolean }): PassClick {
  const kind = leadsToPage(target) ? "link" : "button";
  return {
    ...place,
    kind,
    submitsTo: target.submitsTo ?? (kind === "button" ? target.formSite : null),
    hasLabel: /[\p{L}\p{N}]/u.test(target.label),
    buttonWords: `${target.label} · ${target.words}`,
    around: target.around,
    message: target.message,
  };
}

/** What a request needs, or what is added to a pass. Never forms, messages or time. Forms have a button of their own: see allowForms in pass.ts. */
export type Extra = Partial<Pick<PassTerms, "sites" | "logins" | "details">> & {
  spots?: Spot[]; // for what is typed on one site. What a pass has for all sites doesn't count where you unticked it.
  flows?: Flow[]; // only from Kavach's question at the border
};

/** The part of it that the pass doesn't have yet. {} if there is nothing. */
export function missingFrom(pass: Pass, need: Extra): Extra {
  const missing: Extra = {};
  for (const kind of ["sites", "logins", "details"] as const) {
    const typed = kind === "details" ? (need.spots ?? []).map(({ label }) => label) : [];
    const names = [...new Set([...(need[kind] ?? []), ...typed])].filter((name) => !pass[kind].includes(name));
    if (names.length > 0) missing[kind] = names;
  }
  const spots = pass.withheld.filter((one) => need.spots?.some((spot) => isSameSpot(spot, one)));
  if (spots.length > 0) missing.spots = spots;
  return missing;
}

export function isSameSpot(a: Spot, b: Spot): boolean {
  return a.label === b.label && a.site === b.site;
}
