// Looks around a button for signs that it does something serious: in the title, headings, nearby text, and its form.
import { dangersAround, dangersInAddress, type Danger } from "../worker/danger.ts";
import { isField } from "./describe.ts";
import { headingsAbove, type Submitter } from "./forms.ts";
import { isLike, own } from "./own.ts";
import { isTextVisible, isVisible } from "./visible.ts";

const NEARBY_CHARS = 300;
const TEXT_BOX = "textarea, [contenteditable], [role=textbox]:not(input)";
const CARD_FIELD = /\bcc-(?:number|csc|exp)|card.?(?:number|no\b)|cardnumber|ccnum|\bcv[vc]\b/i;

/** Only the kinds of danger, not the words. So a title that keeps changing doesn't make every click out of date. */
export function dangersNear(element: Element, form: HTMLFormElement | null, goesTo: string | null): Danger[] {
  const place = form ?? element;
  const fields = form ? Array.from(own(form, "elements")) : [];
  const found = [
    ...dangersAround(headingsAbove(place)),
    ...dangersAround(form ? `${own(form, "getAttribute").call(form, "aria-label") ?? ""} · ${textIn(form)}` : ""),
    ...dangersAround(textBefore(place)),
    ...dangersInAddress(goesTo ?? ""),
    ...(fields.some(isCardField) ? ["paying" as const] : []),
    ...(fields.some((field) => field.matches("input[type=password]")) ? ["security" as const] : []),
  ];
  return [...new Set(found)].sort();
}

/** Whether a form has a visible text box for more than one line. Outside a form, whether the element is one itself. */
export function hasTextBox(element: Element, form: HTMLFormElement | null): boolean {
  if (!form) return element.matches(TEXT_BOX);
  const boxes = [...Array.from(own(form, "elements")), ...Array.from(own(form, "querySelectorAll").call(form, TEXT_BOX))];
  return boxes.some((box) => box.matches(TEXT_BOX) && isVisible(box));
}

/** The form that a button or field belongs to, also if only the page's script would send it. */
export function formAround(element: Element): HTMLFormElement | null {
  const owner = element.closest<Submitter | HTMLSelectElement | HTMLTextAreaElement>("button, input, select, textarea");
  return owner?.form ?? element.closest("form");
}

function isCardField(field: Element): boolean {
  if (!(field instanceof HTMLInputElement) || field.type === "hidden") return false;
  return CARD_FIELD.test([field.autocomplete, field.name, field.id].join(" "));
}

/** The visible text inside a form, without the words on buttons and links: they are about other clicks. */
function textIn(form: Element): string {
  const walker = document.createTreeWalker(form, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];
  while (walker.nextNode()) if (countsAsText(walker.currentNode as Text, form)) texts.push((walker.currentNode as Text).data);
  return texts.join(" ");
}

/** The last 300 characters before an element. */
function textBefore(place: Element): string {
  const walker = document.createTreeWalker(own(place, "getRootNode").call(place), NodeFilter.SHOW_TEXT);
  walker.currentNode = place;
  let text = "";
  while (text.length < NEARBY_CHARS && walker.previousNode()) {
    const node = walker.currentNode as Text;
    if (countsAsText(node, null)) text = `${node.data.replace(/\s+/g, " ")} ${text}`;
  }
  return text.slice(-NEARBY_CHARS);
}

function countsAsText(text: Text, inside: Element | null): boolean {
  if (text.data.trim() === "") return false;
  for (let outer = text.parentElement; outer && outer !== inside; outer = own(outer, "parentElement")) {
    if (isLike(outer, "button, a[href], [role=button], [role=link], select, script, style") || isField(outer)) return false;
  }
  return isTextVisible(text);
}
