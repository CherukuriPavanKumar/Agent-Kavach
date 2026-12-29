// What the card says about a pass. It has room for one site, one login and one detail, and counts them if there are more.
import type { PassTerms } from "../../shared/messages.ts";

type Names = Pick<PassTerms, "sites" | "logins" | "details">;

export function cardLines({ sites, logins, details }: Names): { title: string; about: string } {
  const more = sites.length - 1;
  const names = [
    ...(logins.length > 0 ? [logins.length === 1 ? `login “${logins[0]}”` : `${logins.length} logins`] : []),
    ...(details.length > 0 ? [details.length === 1 ? `[${details[0]}]` : `${details.length} details`] : []),
  ].join(" and ");
  const others = more > 0 ? `and ${more} more ${more === 1 ? "site" : "sites"}` : "";
  return { title: sites[0] ?? "No site", about: [others, names].filter((text) => text !== "").join(", ") || "no logins or details" };
}

/** Whether the card says it all. If not, the full list must be on the same screen. "wanted" is what the agent asked for. */
export function fitsOnCard(terms: PassTerms, wanted: PassTerms): boolean {
  const { sites, logins, details, flows, forms, messages } = terms;
  const isSmall = sites.length === 1 && logins.length <= 1 && details.length <= 1;
  return isSmall && flows.length === 0 && wanted.flows.length === 0 && !forms && !messages && !wanted.messages;
}
