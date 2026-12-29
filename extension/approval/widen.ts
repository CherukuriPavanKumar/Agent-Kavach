// The question that adds something to a running pass. It shows only what would be added.
import type { CardText } from "../panel/card.ts";
import { element } from "../panel/element.ts";
import type { Question } from "../worker/approvals.ts";
import type { Spot } from "../worker/pass-rules.ts";
import { checkbox, group, ticked } from "./checkbox.ts";
import { quiet } from "./screen.ts";

type Widen = { card: CardText; parts: HTMLElement[]; spots: () => Spot[] };

/** The names come from your vault, and the sites are plain addresses. "spots" gives what is ticked at that moment. */
export function widenForm({ add, values, mayType }: Extract<Question, { kind: "widen" }>): Widen {
  const { sites = [], logins = [], details = [], spots = [] } = add;
  const boxes = sites.map((site) => ({ site, labels: mayType.map((label) => checkbox(label, true, `${label}: ${values[label]}`)) }));
  const names = [...sites, ...logins.map((name) => `login “${name}”`), ...[...details, ...spots.map(({ label }) => label)].map((label) => `[${label}]`)];
  const parts = [
    ...boxes.flatMap(({ site, labels }) => [
      element("p", `Site: ${site}`),
      ...(labels.length > 0 ? [group("The agent may then type these there", ...labels)] : []),
    ]),
    ...logins.map((name) => element("p", `Login: ${name}`)),
    ...details.map((label) => element("p", `Detail: [${label}], which is ${values[label]}`)),
    ...spots.map(({ label, site }) => element("p", `Detail: [${label}], which is ${values[label]}, on ${site}`)),
    ...(sites.length > 0 ? [quiet("The agent may then use this site. Sending forms and messages there still asks you.")] : []),
    ...(details.length > 0 ? [quiet(`The agent may then type this detail on every ${sites.length > 0 ? "other " : ""}site in the pass. It sees only the name in brackets.`)] : []),
  ];
  return {
    card: { label: "Add to your pass", title: names[0] ?? "", more: names.length > 1 ? `and ${names.length - 1} more` : "", about: "not in the pass yet" },
    parts,
    spots: () => boxes.flatMap(({ site, labels }) => ticked(labels).map((label) => ({ label, site }))),
  };
}
