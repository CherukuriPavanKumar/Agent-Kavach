// The question that adds something to a running pass. It shows only what would be added.
import { element } from "../panel/element.ts";
import type { Question } from "../worker/approvals.ts";
import type { Spot } from "../worker/pass-rules.ts";
import { checkbox, group, ticked } from "./checkbox.ts";

/** The names come from your vault, and the sites are plain addresses. "spots" gives what is ticked at that moment. */
export function widenForm({ add, values, mayType }: Extract<Question, { kind: "widen" }>): { parts: HTMLElement[]; spots: () => Spot[] } {
  const { sites = [], logins = [], details = [], spots = [] } = add;
  const boxes = sites.map((site) => ({ site, labels: mayType.map((label) => checkbox(label, true, `${label}: ${values[label]}`)) }));
  const parts = [
    element("h2", "Add this to the pass?"),
    ...boxes.flatMap(({ site, labels }) => [
      element("p", `Site: ${site}`),
      ...(labels.length > 0 ? [group("The agent may then type these there", ...labels)] : []),
    ]),
    ...logins.map((name) => element("p", `Login: ${name}`)),
    ...details.map((label) => element("p", `Detail: [${label}], which is ${values[label]}`)),
    ...spots.map(({ label, site }) => element("p", `Detail: [${label}], which is ${values[label]}, on ${site}`)),
    ...(sites.length > 0 ? [element("p", "The agent may then use this site. Sending forms and messages there still asks you.")] : []),
    ...(details.length > 0 ? [element("p", `The agent may then type this detail on every ${sites.length > 0 ? "other " : ""}site in the pass. It sees only the name in brackets.`)] : []),
  ];
  return { parts, spots: () => boxes.flatMap(({ site, labels }) => ticked(labels).map((label) => ({ label, site }))) };
}
