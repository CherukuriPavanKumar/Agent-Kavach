// The short list at the top of a pass request: what the pass would allow if you approved it now.
import type { PassTerms } from "../../shared/messages.ts";
import { element, flowText } from "../panel/element.ts";
import type { Values } from "../worker/approvals.ts";

/** "terms" is the request as you have edited it, and "wanted" is what the agent asked for. */
export function summaryLines(terms: PassTerms, wanted: PassTerms, values: Values): HTMLElement[] {
  return [
    ...line("Sites", "site", terms.sites),
    ...line("Logins", "login", terms.logins),
    ...line("Details", "detail", terms.details.map((label) => `${label}: ${values[label]}`)),
    ...(wanted.flows.length > 0 ? line("Between sites", "between", terms.flows.map(flowText)) : []),
    ...line("Time", "time", [terms.minutes === 1 ? "1 minute" : `${terms.minutes} minutes`]),
    ...line("Forms", "forms", [wanted.forms ? "The agent wants to send them without asking you. You choose below." : sending(terms.forms)]),
    ...line("Messages", "messages", [`${sending(terms.messages)}${wanted.messages && !terms.messages ? " The agent wants to send them without asking. You can allow that under “Edit”." : ""}`]),
  ];
}

function sending(isAllowed: boolean): string {
  return isAllowed ? "Sent on these sites without asking you." : "Kavach asks you first.";
}

/** "kind" is for the line that says what is out of view: see below.ts. */
function line(name: string, kind: string, values: string[]): HTMLElement[] {
  const shown = (values.length > 0 ? values : ["none"]).map((value) => element("div", value));
  for (const one of shown) one.dataset.kind = values.length > 0 ? kind : "text";
  return [element("dt", name), element("dd", "", ...shown)];
}
