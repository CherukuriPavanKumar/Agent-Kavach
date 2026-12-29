// Checks what the agent asks for in a pass, and what you have made of it before you approve.
import { MAX_PASS_MINUTES, PASS_MINUTES } from "../../shared/config.ts";
import type { Flow, PassTerms, ToolRequest } from "../../shared/messages.ts";
import type { RefusalCode } from "../../shared/refusals.ts";
import { siteFrom } from "./address.ts";

export type PassRequest = Extract<ToolRequest, { tool: "request_pass" }>;

/** The full terms of a request, or why it can't be shown to you. "known" is what your vault has. */
export function termsWanted(request: PassRequest, known: { logins: string[]; details: string[] }): PassTerms | RefusalCode {
  const sites = request.sites.map(siteFrom);
  const flows = (request.flows ?? []).map(({ from, to }) => ({ from: siteFrom(from), to: siteFrom(to) }));
  if (!/[\p{L}\p{N}]/u.test(request.goal) || !areAllThere(sites) || !areFlows(flows)) return "bad_pass";
  const logins = unique(request.logins ?? []);
  const details = unique((request.details ?? []).map((label) => label.replace(/^\[(.*)\]$/, "$1")));
  if (!isPartOf(logins, known.logins) || !isPartOf(details, known.details)) return "unknown_secret";
  const { forms = false, messages = false, minutes = PASS_MINUTES } = request;
  const between = uniqueFlows(flows.filter(({ from, to }) => from !== to));
  return { sites: unique(sites), logins, details, flows: between, forms, messages, minutes };
}

/** The terms as you edited them, or a problem to show. You can take things out, add sites, and choose the rest. */
export function checkTerms(terms: PassTerms | undefined, wanted: PassTerms): PassTerms | string {
  if (!terms) return "This pass can't be approved like that.";
  const sites = terms.sites.map(siteFrom);
  if (sites.length === 0) return "A pass needs at least one site.";
  if (!areAllThere(sites)) return "Write the site in full, starting with https://, such as https://shop.example";
  if (!Number.isInteger(terms.minutes) || terms.minutes < 1 || terms.minutes > MAX_PASS_MINUTES) {
    return `Choose between 1 and ${MAX_PASS_MINUTES} minutes.`;
  }
  if (!isPartOf(terms.logins, wanted.logins) || !isPartOf(terms.details, wanted.details)) {
    return "This has a login or detail that the agent hasn't asked for.";
  }
  if (!terms.flows.every((flow) => wanted.flows.some((one) => isSameFlow(one, flow)))) {
    return "This lets text move between two sites that the agent hasn't asked for.";
  }
  return { ...terms, sites: unique(sites) };
}

/** The agent's words as one plain line that can't look like Kavach's own: no line breaks, nothing invisible, no double quotes. */
export function asClaim(text: string): string {
  return withoutQuotes(text)
    .replace(/(?:(?![\u200C\u200D])[\p{C}\p{Z}\s])+/gu, " ") // but Hindi, for example, needs these two invisible letters
    .trim();
}

/** So that a text in quotes can't seem to end before it does, or to start again. */
export function withoutQuotes(text: string): string {
  return text
    .replace(/["“”„‟«»＂〝〞〟❝❞❠″‴‶‷⁗ʺ״˝ˮ˵˶〃⹂『』《》≪≫⟪⟫🙶🙷🙸]/gu, "’")
    .replace(/['’‘‚‛`´ʹʼʻʽˋˊ′‵＇‹›❛❜❟](?:[\u200C\u200D]*['’‘‚‛`´ʹʼʻʽˋˊ′‵＇‹›❛❜❟])+/g, "’"); // two single quotes look like a double one
}

/** Words of an agent or a website, in quotes. Everything that shows such words goes through here. */
export function quoted(words: string): string {
  return `“${withoutQuotes(words)}”`;
}

export function isSameFlow(a: Flow, b: Flow): boolean {
  return a.from === b.from && a.to === b.to;
}

export function uniqueFlows(flows: Flow[]): Flow[] {
  return flows.filter((flow, i) => flows.findIndex((one) => isSameFlow(one, flow)) === i);
}

function areFlows(flows: { from: string | null; to: string | null }[]): flows is Flow[] {
  return flows.every(({ from, to }) => from !== null && to !== null);
}

function areAllThere(sites: (string | null)[]): sites is string[] {
  return !sites.includes(null);
}

function isPartOf(names: string[], all: string[]): boolean {
  return names.every((name) => all.includes(name));
}

function unique(names: string[]): string[] {
  return [...new Set(names)];
}
