// Presses Enter in a field. A browser ignores a script's Enter key, except that the page's own scripts hear it.
// So the page hears it first, and then Kavach sends the form itself, as the browser would for a person.
import type { ClickTarget, EnterAnswer } from "../content-messages.ts";
import { dangersNear, formAround, hasTextBox } from "./around.ts";
import { inRightTab, wordsOn } from "./click.ts";
import { describe, elementOf, isSame, labelOf } from "./describe.ts";
import { addressOf, isInSearch, isSearchField, NO_FORM, originOf, sendingFacts, type Submitter } from "./forms.ts";
import { own } from "./own.ts";

/** What Enter would send: a form, with its button if it has one. */
type Sending = { form: HTMLFormElement; button: Submitter | null };

/** Gives null if it is gone, can't be seen, or is not a field. */
export function describeEnter(localId: number): EnterAnswer | null {
  const element = elementOf(localId);
  const item = element && describe(element);
  if (!item || item.type !== "field") return null;
  const sending = whatIsSent(element);
  const { button } = sending ?? {};
  // If the browser would send nothing, only the page's script knows what Enter does. So it counts as sending something.
  const unknown = { ...NO_FORM, submits: true, plainSearch: isSearchBox(element) };
  const facts = sending ? sendingFacts(sending.form, button ?? null) : unknown;
  const around = sending?.form ?? formAround(element);
  const formAddress = facts.goesTo ?? addressOf(around);
  return {
    field: item.label,
    target: {
      kind: "button",
      label: button ? labelOf(button) : item.label,
      words: `${button ? wordsOn(button) : ""} (Enter)`.trim(), // never empty, because a key needs no label
      link: null,
      disabled: element.matches(":disabled, [aria-disabled=true]"),
      ...facts,
      formSite: formAddress && originOf(formAddress),
      around: dangersNear(element, around, formAddress),
      message: hasTextBox(element, around),
    },
  };
}

/** Answers whether it will press, and only then does, because it can unload the page. */
export function pressEnter(localId: number, expected: ClickTarget, answer: (willPress: boolean) => void): void {
  const isAsExpected = () => {
    const now = describeEnter(localId)?.target;
    return now !== undefined && isSame(now, expected);
  };
  if (!isAsExpected()) return answer(false);
  answer(true);
  const element = elementOf(localId)!;
  const goesOn = sendKey(element, "keydown") && sendKey(element, "keypress");
  // The page may have changed the form when it heard the key. Then it is no longer what was allowed.
  if (goesOn && isAsExpected()) {
    const sending = whatIsSent(element);
    if (sending) send(sending);
  }
  sendKey(element, "keyup");
}

/** False if the page has handled the key itself. */
function sendKey(element: Element, type: string): boolean {
  const key = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
  return element.dispatchEvent(new KeyboardEvent(type, key));
}

function send({ form, button }: Sending): void {
  if (button) return inRightTab(button, () => button.click());
  own(form, "requestSubmit").call(form);
}

const TEXT_INPUT =
  "input:is(:not([type]), [type=text], [type=search], [type=tel], [type=url], [type=email], [type=password], " +
  "[type=date], [type=month], [type=week], [type=time], [type=datetime-local], [type=number])";

/** The browser's own rules: Enter presses the form's first button. Without one, it sends a form with a single field. */
function whatIsSent(element: Element): Sending | null {
  const form = element instanceof HTMLInputElement ? element.form : null; // in a large text box it starts a new line
  if (!form) return null;
  // Not form.elements, because image buttons are missing there.
  const page = own(form, "getRootNode").call(form) as Document | ShadowRoot;
  const inForm = Array.from(page.querySelectorAll<Submitter>("button, input")).filter((one) => one.form === form);
  const button = inForm.find(({ type }) => type === "submit" || type === "image");
  if (button) return button.disabled ? null : { form, button };
  return inForm.filter((one) => one.matches(TEXT_INPUT)).length === 1 ? { form, button: null } : null;
}

function isSearchBox(element: Element): boolean {
  return isSearchField(element) || element.matches("[role=searchbox]") || isInSearch(element);
}
