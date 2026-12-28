// Makes one element with plain text in it. Text from a page or an agent can never become markup this way.

import type { Flow } from "../../shared/messages.ts";
import { ELSEWHERE, UNKNOWN } from "../worker/border-rules.ts";

export function element<K extends keyof HTMLElementTagNameMap>(name: K, text = "", ...inside: Node[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(name);
  made.append(text, ...inside);
  return made;
}

/** The agent's own words, in quotes and in a box of their own, so that they can't pass as Kavach's. */
export function claim(text: string): HTMLElement {
  const quote = element("blockquote", `“${text}”`);
  quote.className = "claim";
  return quote;
}

/** A site's address, or words for one that has none. */
export function siteName(site: string): string {
  if (site === UNKNOWN) return "a site that was read before the browser was restarted";
  if (site === ELSEWHERE) return "another site that Kavach can't make out";
  return site === "null" ? "a frame without a site of its own" : site;
}

export function flowText({ from, to }: Flow): string {
  return `Text from ${siteName(from)} may go to ${siteName(to)}`;
}
