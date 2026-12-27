// Finds out what a button would do with its form: where it goes, and what kind of form it is.
import type { ClickTarget } from "../content-messages.ts";
import { numberOf, visibleText } from "./describe.ts";

type Submitter = HTMLButtonElement | HTMLInputElement;
type FormFacts = Pick<
  ClickTarget,
  "goesTo" | "submits" | "formWords" | "plainSearch" | "formId" | "submitsTo" | "invalidForm" | "passwordFields" | "newPassword"
>;

const NO_FORM: FormFacts = {
  goesTo: null, submits: false, formWords: "", plainSearch: false, formId: null, submitsTo: null, invalidForm: false,
  passwordFields: 0, newPassword: false,
};

/** The button that a click on this element would press. The element can be inside it. */
export function submitterOf(element: Element): Submitter | null {
  const button = element.closest<Submitter>("button, input");
  return button?.form && (button.type === "submit" || button.type === "image") ? button : null;
}

export function formFacts(element: Element): FormFacts {
  const submitter = submitterOf(element);
  if (!submitter) return NO_FORM;
  const form = submitter.form!;
  const method = submitter.hasAttribute("formmethod") ? submitter.formMethod : own(form, "method");
  if (method === "dialog") return NO_FORM; // it only closes a box on the page

  const fields = Array.from(own(form, "elements")).filter((field) => field instanceof HTMLInputElement);
  const passwords = fields.filter((field) => field.type === "password");
  const forSearching = fields.some(
    (field) => field.type === "search" || (field.type === "text" && /^(q|query|search)$/i.test(field.name)),
  );
  const inSearch = own(form, "closest").call(form, "search, [role=search]") !== null;
  // The button can send the form somewhere else than the form itself says.
  const goesTo = submitter.hasAttribute("formaction") ? submitter.formAction : own(form, "action");
  return {
    goesTo,
    submits: true,
    formWords: headingsOf(form),
    plainSearch: method === "get" && passwords.length === 0 && (forSearching || inSearch),
    formId: numberOf(form),
    submitsTo: originOf(goesTo),
    invalidForm: !submitter.formNoValidate && !own(form, "noValidate") && own(form, "matches").call(form, ":invalid"),
    passwordFields: passwords.length,
    newPassword: passwords.some((field) => /\bnew-password\b/i.test(field.getAttribute("autocomplete") ?? "")),
  };
}

/** A form's own property. A field named "action" would otherwise hide the form's real action. */
export function own<K extends keyof HTMLFormElement>(form: HTMLFormElement, key: K): HTMLFormElement[K] {
  return Reflect.get(HTMLFormElement.prototype, key, form);
}

function headingsOf(form: HTMLFormElement): string {
  const headings = own(form, "querySelectorAll").call(form, "h1, h2, h3, h4, h5, h6, legend, [role=heading]");
  const label = own(form, "getAttribute").call(form, "aria-label") ?? "";
  return [label, ...Array.from(headings, visibleText)].join(" · ");
}

function originOf(address: string): string {
  return URL.canParse(address) ? new URL(address).origin : "null";
}
