// The short list at the top of a pass request: what the pass would allow if you approved it now.
import type { PassTerms } from "../../shared/messages.ts";
import { element, flowText } from "../panel/element.ts";
import type { Values } from "../worker/approvals.ts";

/** "terms" is the request as you have edited it, and "wanted" is what the agent asked for. */
export function summaryLines(terms: PassTerms, wanted: PassTerms, values: Values): HTMLElement[] {
  return [
    ...line("Sites", terms.sites),
    ...line("Logins", terms.logins),
    ...line("Details", terms.details.map((label) => `${label}: ${values[label]}`)),
    ...(wanted.flows.length > 0 ? line("Between sites", terms.flows.map(flowText)) : []),
    ...line("Time", [terms.minutes === 1 ? "1 minute" : `${terms.minutes} minutes`]),
    ...line("Forms", [sending(terms.forms, wanted.forms)]),
    ...line("Messages", [sending(terms.messages, wanted.messages)]),
  ];
}

function sending(isAllowed: boolean, isWanted: boolean): string {
  if (isAllowed) return "Sent on these sites without asking you.";
  return `Kavach asks you first.${isWanted ? " The agent wants to send them without asking. You can allow that under “Edit”." : ""}`;
}

function line(name: string, values: string[]): HTMLElement[] {
  const shown = values.length > 0 ? values : ["none"];
  return [element("dt", name), element("dd", "", ...shown.map((value) => element("div", value)))];
}
