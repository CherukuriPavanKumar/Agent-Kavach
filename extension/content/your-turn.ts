// Runs in the pages of a Kavach tab while it is your turn, and only then. It tells the worker what you type at the moment
// you type it, so that it can be hidden from the agent later, also if the page changes or closes. It keeps none of it.
import type { TypingMessage } from "../content-messages.ts";
import { isField, numberOf } from "./describe.ts";
import { own } from "./own.ts";
import { contentOf } from "./typed.ts";

const BEFORE = ["focusin", "keydown", "beforeinput"];
const AFTER = ["input", "keyup", "change"]; // "keyup" too, because a page can handle a key itself and change the field by script
const NOT_TYPED = "input:is([type=checkbox], [type=radio], [type=file], [type=range], [type=color], [type=submit], [type=button], [type=reset], [type=image])";
const LETTER = /[\p{L}\p{N}\p{M}]/u;

const marked = globalThis as { kavachIsWatching?: boolean };
let before = new WeakMap<Element, string>(); // what stood in a field when you came to it

// The worker may add this script again, for example for your next turn.
if (!marked.kavachIsWatching) {
  marked.kavachIsWatching = true;
  for (const name of BEFORE) addEventListener(name, noteBefore, true); // "true": before the page's own scripts hear it
  for (const name of AFTER) addEventListener(name, report, true);
  chrome.runtime.onMessage.addListener(onMessage);
}

function stop(): void {
  marked.kavachIsWatching = false;
  for (const name of BEFORE) removeEventListener(name, noteBefore, true);
  for (const name of AFTER) removeEventListener(name, report, true);
  chrome.runtime.onMessage.removeListener(onMessage);
  before = new WeakMap();
}

function onMessage(message: { do: string }): void {
  if (message.do === "stop_watching") stop();
}

function noteBefore(event: Event): void {
  const typed = typedIn(event);
  if (typed && !before.has(typed.field)) before.set(typed.field, typed.text);
}

function report(event: Event): void {
  const typed = typedIn(event);
  if (!typed) return;
  const { field, text } = typed;
  const old = before.get(field) ?? "";
  if (text === old) return; // you only passed through it
  const name = String(numberOf(field));
  const message: TypingMessage = { do: "you_typed", typed: [{ field: name, text }] };
  if (old !== "") message.typed.push({ field: `${name} added`, text: added(old, text) }); // a page may show only that
  chrome.runtime.sendMessage(message).then((isYourTurn) => isYourTurn === false && stop(), () => {});
}

/** The field that you are in and what it has now. Null for an event that the page's script made, or outside a field. */
function typedIn(event: Event): { field: Element; text: string } | null {
  if (!event.isTrusted) return null;
  let element = event.composedPath()[0];
  // From outside, everything in a closed web component looks like the component itself.
  while (element instanceof HTMLElement) {
    const inside: Element | null | undefined = chrome.dom.openOrClosedShadowRoot(element)?.activeElement;
    if (!inside) break;
    element = inside;
  }
  if (!(element instanceof Element) || !isField(element) || element.matches(NOT_TYPED)) return null;
  if (!(element instanceof HTMLInputElement) || element.maxLength !== 1) return { field: element, text: contentOf(element) };
  // Boxes for one letter each, as for a code, are read as one field.
  const around = element.form ?? (element.getRootNode() as Document | ShadowRoot);
  const boxes = Array.from(own(around, "querySelectorAll").call(around, "input[maxlength='1']"));
  return { field: boxes[0] ?? element, text: boxes.map(contentOf).join("") };
}

/** What is new in a text, in whole words. */
function added(old: string, now: string): string {
  const shorter = Math.min(old.length, now.length);
  let start = 0;
  while (start < shorter && old[start] === now[start]) start++;
  let after = 0;
  while (after < shorter - start && old.at(-1 - after) === now.at(-1 - after)) after++;
  let end = now.length - after;
  if (end <= start) return "";
  if (LETTER.test(now[start]!)) while (start > 0 && LETTER.test(now[start - 1]!)) start--;
  if (LETTER.test(now[end - 1]!)) while (end < now.length && LETTER.test(now[end]!)) end++;
  return now.slice(start, end);
}
