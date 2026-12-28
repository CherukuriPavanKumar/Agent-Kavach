// Finds out what a button would do with its form: where it goes, and what kind of form it is.
import type { ClickTarget } from "../content-messages.ts";
import { numberOf, visibleText } from "./describe.ts";
import { wrongFields } from "./wrong-fields.ts";
import { own, titleOfPage } from "./own.ts";
import { isVisible } from "./visible.ts";

export type Submitter = HTMLButtonElement | HTMLInputElement;
type FormFacts = Pick<
  ClickTarget,
  "goesTo" | "submits" | "formWords" | "pageWords" | "plainSearch" | "formId" | "submitsTo" | "invalidForm" | "invalidFields" | "choices" | "passwordFields" | "newPassword"
>;

export const NO_FORM: FormFacts = {
  goesTo: null, submits: false, formWords: "", pageWords: "", plainSearch: false, formId: null, submitsTo: null, invalidForm: false, invalidFields: [],
  choices: [], passwordFields: 0, newPassword: false,
};

/** The button that a click on this element would press. The element can be inside it. */
export function submitterOf(element: Element): Submitter | null {
  const button = element.closest<Submitter>("button, input");
  return button?.form && (button.type === "submit" || button.type === "image") ? button : null;
}

export function formFacts(element: Element): FormFacts {
  const submitter = submitterOf(element);
  return submitter ? sendingFacts(submitter.form!, submitter) : NO_FORM;
}

/** What happens when this form is sent with this button, or without one. */
export function sendingFacts(form: HTMLFormElement, submitter: Submitter | null): FormFacts {
  const method = submitter?.hasAttribute("formmethod") ? submitter.formMethod : own(form, "method");
  if (method === "dialog") return NO_FORM; // it only closes a box on the page

  const elements = Array.from(own(form, "elements"));
  const fields = elements.filter((field) => field instanceof HTMLInputElement);
  const passwords = fields.filter((field) => field.type === "password");
  const forSearching = fields.some(isSearchField);
  // The button can send the form somewhere else than the form itself says.
  const goesTo = submitter?.hasAttribute("formaction") ? submitter.formAction : own(form, "action");
  const invalidForm = !submitter?.formNoValidate && !own(form, "noValidate") && own(form, "matches").call(form, ":invalid");
  return {
    goesTo,
    submits: true,
    formWords: headingsOf(form),
    pageWords: passwords.length > 0 ? headingsAbove(form) : "", // only then, because a title can change often
    plainSearch: method === "get" && passwords.length === 0 && (forSearching || isInSearch(form)),
    formId: numberOf(form),
    submitsTo: originOf(goesTo),
    invalidForm,
    invalidFields: invalidForm ? wrongFields(elements) : [],
    choices: choicesIn(elements),
    passwordFields: passwords.length,
    newPassword: passwords.some((field) => /\bnew-password\b/i.test(field.getAttribute("autocomplete") ?? "")),
  };
}

export function isSearchField(field: Element): boolean {
  if (!(field instanceof HTMLInputElement)) return false;
  return field.type === "search" || (field.type === "text" && /^(q|query|search)$/i.test(field.name));
}

export function isInSearch(element: Element): boolean {
  return own(element, "closest").call(element, "search, [role=search]") !== null;
}

/** The fields that a person could fill in or choose from. A checkbox isn't one, because of "Remember me". */
function choicesIn(elements: Element[]): number[] {
  const notText = "[type=hidden], [type=checkbox], [type=radio], [type=submit], [type=button], [type=reset], [type=image]";
  return elements
    .filter((element) => element.matches("input, textarea, select") && !element.matches(notText))
    .filter((element) => !element.matches(":disabled, [readonly]") && isVisible(element))
    .map(numberOf);
}

const HEADINGS = "h1, h2, h3, h4, h5, h6, legend, [role=heading]";

function headingsOf(form: HTMLFormElement): string {
  const headings = own(form, "querySelectorAll").call(form, HEADINGS);
  const label = own(form, "getAttribute").call(form, "aria-label") ?? "";
  return [label, ...Array.from(headings, visibleText)].join(" · ");
}

/** The page's title, and every heading above an element. */
export function headingsAbove(element: Element): string {
  const above = Array.from(document.querySelectorAll(HEADINGS)).filter((heading) => {
    return heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  return [titleOfPage(), ...above.map(visibleText)].join(" · ");
}

/** Where a form goes if nothing else is said. Null without a form. */
export function addressOf(form: HTMLFormElement | null): string | null {
  return form && own(form, "action");
}

/** Every site a form can go to, because each of its buttons can send it somewhere else. */
export function sitesOf(form: HTMLFormElement | null): string[] {
  if (!form) return [];
  const page = own(form, "getRootNode").call(form) as Document | ShadowRoot;
  const buttons = Array.from(page.querySelectorAll<Submitter>("button[formaction], input[formaction]")).filter((one) => one.form === form);
  return [...new Set([own(form, "action"), ...buttons.map(({ formAction }) => formAction)].map(originOf))];
}

export function originOf(address: string): string {
  return URL.canParse(address) ? new URL(address).origin : "null";
}
