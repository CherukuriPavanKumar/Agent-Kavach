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

/** The page as the agent gets it. */
export function withPlainFrames(page: Page): Page {
  return { ...page, items: page.items.map((item) => (item.frame ? { ...item, frame: originOfFrame(item.frame) } : item)) };
}
