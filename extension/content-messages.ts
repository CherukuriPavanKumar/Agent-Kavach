// What the worker can ask the script inside a page, and what it gets back.
// These answers are not masked yet, so they must never leave the extension as they are.
import type { PageItem } from "../shared/messages.ts";
import type { ClickFacts } from "./worker/click-rules.ts";

export type ContentMessage =
  | { do: "read" } // gives DocumentRead, or null
  | { do: "describe_click"; localId: number } // gives ClickTarget, or null if it is gone
  | { do: "click"; localId: number; expected: ClickTarget } // gives false if it is no longer as expected
  | { do: "settle" }; // gives true once the page is still

/** An item as the page's script sees it: with a number of its own, and not knowing which frame it is in. */
type InPage<T> = T extends { id: number } ? Omit<T, "id" | "frame"> & { localId: number } : Omit<T, "frame">;
export type RawItem = InPage<PageItem>;

/** Marks where a visible frame stands on the page. The number is its position in window.frames. */
export type FramePlace = { type: "frame"; index: number };

export type DocumentRead = {
  address: string;
  origin: string; // "null" for a sandboxed frame
  title: string;
  /** Which frame this is: [] for the page itself, [2, 0] for the first frame inside its third frame. */
  path: number[];
  items: (RawItem | FramePlace)[];
};

/** Everything that matters about a click before it happens. If any of it changes, the click is refused. */
export type ClickTarget = Omit<ClickFacts, "kavachLogin"> & {
  disabled: boolean;
  goesTo: string | null; // the full address of the link, or of the form it would send
  formId: number | null; // the form it would send
  submitsTo: string | null; // the site that form goes to
  passwordFields: number;
  newPassword: boolean; // a field for choosing a password, as on a sign-up form
};
