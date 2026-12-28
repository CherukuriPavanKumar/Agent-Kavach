// A sandboxed frame has the origin "null", but its page can still be from a site, such as your bank.
// Inside the worker its name says which one, as in "null https://bank.example". The agent only gets "null".
import type { Page } from "../../shared/messages.ts";

export function sandboxName(site: string): string {
  return `null ${site}`;
}

/** The site whose page is in a sandboxed frame. Null for any other frame, and if the frame's text was written by the page around it. */
export function siteInSandbox(frame: string): string | null {
  return frame.startsWith("null ") ? frame.slice("null ".length) : null;
}

/** What the browser itself calls the frame. */
export function originOfFrame(frame: string): string {
  return siteInSandbox(frame) === null ? frame : "null";
}

/** The other sites whose frames stand in a page, sandboxed or not. */
export function sitesInFrames(page: Page): string[] {
  const names = page.items.flatMap(({ frame }) => (frame ? [siteInSandbox(frame) ?? frame] : []));
  return [...new Set(names)].filter((name) => name !== "null");
}

/** The page as the agent gets it. */
export function withPlainFrames(page: Page): Page {
  const plain = <T extends { frame?: string }>(one: T) => (one.frame ? { ...one, frame: originOfFrame(one.frame) } : one);
  return { ...page, ...(page.outline && { outline: page.outline.map(plain) }), items: page.items.map(plain) };
}
