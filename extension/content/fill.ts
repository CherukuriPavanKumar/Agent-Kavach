// Fills fields, checkboxes and dropdowns. Checks right before that nothing has changed since the worker decided.
import type { FieldTarget } from "../content-messages.ts";
import { codeRoom } from "../worker/code-field.ts";
import { formAround } from "./around.ts";
import { describe, elementOf, isChecked, isOwnCheckbox, isSame, labelOf, numberOf, tidy } from "./describe.ts";
import { sitesOf } from "./forms.ts";
import { forgetTyped, rememberTyped } from "./typed.ts";
import { isVisible } from "./visible.ts";

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** Gives null if it is gone, can't be seen, or is not something to fill. */
export function describeField(localId: number): FieldTarget | null {
  const element = elementOf(localId);
  const item = element && describe(element);
  if (!item || (item.type !== "field" && item.type !== "checkbox" && item.type !== "choice")) return null;
  const isTextField = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
  const form = isTextField || element instanceof HTMLSelectElement ? element.form : null;
  return {
    type: item.type,
    inputType: typeOf(element),
    editable:
      !element.matches(":disabled, [aria-disabled=true]") &&
      (isTextField ? !element.readOnly : element instanceof HTMLSelectElement || isOwnCheckbox(element) || isTextEditor(element)),
    visible: isVisible(element),
    frameOrigin: self.origin,
    outerOrigins: Array.from(location.ancestorOrigins),
    codeRoom: roomForCode(element),
    formId: form && numberOf(form),
    sendsTo: sitesOf(formAround(element)).filter((site) => site !== self.origin),
    options: element instanceof HTMLSelectElement ? Array.from(element.options, optionText) : [],
  };
}

/** Whether this field can hold this text. A date field can't hold "tomorrow", for example. */
export function takesText(localId: number, text: string): boolean {
  const element = elementOf(localId);
  if (!(element instanceof HTMLInputElement)) return true;
  if (element.type === "file") return false; // only a person can choose a file
  if (!/^(number|range|color|date|time|datetime-local|month|week)$/.test(element.type)) return true;
  const trial = document.createElement("input"); // never on the page
  trial.type = element.type;
  trial.min = element.min;
  trial.max = element.max;
  trial.step = element.step;
  trial.value = text;
  return trial.value === text;
}

/**
 * Checks and fills in one go, so no code of the page can run in between. For that reason it doesn't focus the
 * field first. Gives false if it is no longer as expected. For a dropdown, the value is an option's position.
 */
export function fillItem(localId: number, value: string | boolean | number, expected: FieldTarget, isPrivate: boolean): boolean {
  const now = describeField(localId);
  if (!now || !isSame(now, expected)) return false;
  const element = elementOf(localId)!;

  if (typeof value === "boolean") {
    // A real click, because it also turns off the other radio buttons and tells the page.
    if (isChecked(element) !== value) (element as HTMLElement).click();
    return true;
  }
  if (typeof value === "number") {
    (element as HTMLSelectElement).selectedIndex = value;
  } else {
    // This script has its own view of the element, so a page that replaces "value" doesn't notice this.
    // Pages such as React's then see from the event that something has changed.
    if (isTextEditor(element)) element.textContent = value;
    else (element as TextField).value = value;
    if (isPrivate) forgetTyped(element);
    else rememberTyped(element);
  }
  element.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function roomForCode(element: Element): number {
  if (!(element instanceof HTMLInputElement)) return 0;
  const { type, autocomplete, maxLength, name, id, placeholder } = element;
  return codeRoom({ type, autocomplete, maxLength, words: [labelOf(element), name, id, placeholder] });
}

function typeOf(element: Element): string {
  if (element instanceof HTMLInputElement) return element.type;
  if (isOwnCheckbox(element)) return /radio/.test(element.getAttribute("role")!) ? "radio" : "checkbox";
  return element instanceof HTMLTextAreaElement ? "textarea" : "editable";
}

function isTextEditor(element: Element): boolean {
  return element instanceof HTMLElement && element.isContentEditable;
}

/** Null for an option that can't be chosen. */
function optionText(option: HTMLOptionElement): string | null {
  const isOff = option.disabled || option.matches("optgroup[disabled] > option");
  return isOff ? null : tidy(option.label);
}
