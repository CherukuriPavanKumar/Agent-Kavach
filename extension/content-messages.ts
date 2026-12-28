// What the worker can ask the script inside a page, and what it gets back.
// These answers are not masked yet, so they must never leave the extension as they are.
import type { Expected } from "../shared/refusals.ts";
import type { PageItem } from "../shared/messages.ts";
import type { ClickFacts } from "./worker/click-rules.ts";
import type { Danger } from "./worker/danger.ts";
import type { FieldFacts } from "./worker/fill-rules.ts";

/** Stands in a text where two elements touch, as in <b>Phone</b><i>98765</i>. It is invisible, and never sent. */
export const EDGE = "\u2060";

export type ContentMessage =
  | { do: "read" } // gives DocumentRead, or null
  | { do: "describe_click"; localId: number } // gives ClickTarget, or null if it is gone
  | { do: "click"; localId: number; expected: ClickTarget } // gives false if it is no longer as expected
  | { do: "describe_enter"; localId: number } // gives EnterAnswer, or null if it is gone
  | { do: "press_enter"; localId: number; expected: ClickTarget } // gives false if it is no longer as expected
  | { do: "describe_field"; localId: number; text: string } // gives FieldAnswer, or null if it is gone
  // Gives false if it is no longer as expected. For a dropdown, the value is an option's position.
  | { do: "fill"; localId: number; value: string | boolean | number; expected: FieldTarget; isPrivate: boolean }
  | { do: "look" } // gives a short code for all that can be seen, to notice a change
  | { do: "settle" }; // gives true once the page is still

/** From the script that runs during your turn: what a field has in it after you typed. Gives false if it isn't your turn. */
export type TypingMessage = { do: "you_typed"; typed: { field: string; text: string }[] };

/** Until when a message may be acted on, so that a page that was stuck doesn't do it much later. */
export type Timed = { until: number };

/** An item as the page's script sees it: with a number of its own, and not knowing which frame it is in. */
type InPage<T> = T extends { id: number } ? Omit<T, "id" | "frame"> & { localId: number } : Omit<T, "frame">;
export type RawItem = InPage<PageItem> & { mark?: RawMark };
/** For an outline: the heading that the item is or is in, and the form that a field or button is in. Never sent. */
export type RawMark = { heading?: { localId: number; level: number }; form?: number };

/** Marks where a visible frame stands on the page. The number is its position in window.frames. */
export type FramePlace = { type: "frame"; index: number };

export type DocumentRead = {
  address: string;
  origin: string; // "null" for a sandboxed frame
  title: string;
  /** Which frame this is: [] for the page itself, [2, 0] for the first frame inside its third frame. */
  path: number[];
  items: (RawItem | FramePlace)[];
  canLogOut: boolean; // whether there is a way to log out, also one that can't be seen now
};

/** Everything that matters about a click before it happens. If any of it changes, the click is refused. */
export type ClickTarget = Omit<ClickFacts, "kavachLogin"> & {
  disabled: boolean;
  link: string | null; // the full address of the link it is, or is in
  formId: number | null; // the form it would send
  submitsTo: string | null; // the site that form goes to
  formSite: string | null; // the site that the form around it goes to, also if only the page's script would send it
  invalidForm: boolean; // the browser itself won't send it as it is now
  invalidFields: { localId: number; expects: Expected }[]; // because of these
  passwordFields: number;
  choices: number[]; // the fields in the form that a person could fill in
  newPassword: boolean; // a field for choosing a password, as on a sign-up form
  around: Danger[]; // signs in the title, headings, nearby text, form fields and form address
  message: boolean; // its form has a large text box, so it probably sends a message
};

/** What Enter would do in a field, said as a click, because it mostly presses the form's button. */
export type EnterAnswer = { field: string; target: ClickTarget }; // the field's label, and what it leads to

/** Everything that matters about a field before it is filled. If any of it changes, nothing is typed. */
export type FieldTarget = FieldFacts & {
  type: "field" | "checkbox" | "choice";
  formId: number | null;
  sendsTo: string[]; // the other sites that its form can go to
  options: (string | null)[]; // of a dropdown. Null for one that can't be chosen.
};
export type FieldAnswer = { field: FieldTarget; label: string; takesText: boolean };
