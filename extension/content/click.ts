// Clicks things on the page. Each time it first checks that nothing has changed since the worker decided.
import type { ClickTarget } from "../content-messages.ts";
import { allText, describe, elementOf, isSame, tidy, visibleText } from "./describe.ts";
import { dangersNear, formAround, hasTextBox } from "./around.ts";
import { addressOf, formFacts, originOf, submitterOf } from "./forms.ts";
import { own } from "./own.ts";

/** Gives null if it is gone, can't be seen, or is no longer something to click. */
export function describeClick(localId: number): ClickTarget | null {
  const element = elementOf(localId);
  const item = element && describe(element);
  if (!item || (item.type !== "link" && item.type !== "button")) return null;
  const form = formFacts(element);
  const around = formAround(element);
  const formAddress = form.goesTo ?? addressOf(around);
  const href = element.closest("a, area")?.getAttribute("href") ?? null;
  const link = href === null ? null : URL.parse(href, document.baseURI);
  return {
    kind: item.type,
    label: item.label,
    words: wordsOn(element),
    disabled: item.disabled ?? false,
    link: link && /^https?:$/.test(link.protocol) ? link.href : null,
    ...form,
    goesTo: form.goesTo ?? href,
    formSite: formAddress && originOf(formAddress),
    around: dangersNear(element, around, formAddress),
    message: hasTextBox(element, around),
  };
}

/** Everything written on something to click, also what only screen readers get. */
export function wordsOn(element: Element): string {
  const ownWords = element instanceof HTMLInputElement ? element.value : ""; // what an <input> button says
  return tidy([ownWords, visibleText(element), allText(element), element.getAttribute("title")].join(" "));
}

/** Answers whether it will click, and only then clicks, because a click can unload the page. */
export function clickItem(localId: number, expected: ClickTarget, answer: (willClick: boolean) => void): void {
  const now = describeClick(localId);
  if (!now || !isSame(now, expected)) return answer(false);
  answer(true);
  const element = elementOf(localId)!;
  inRightTab(element, () => {
    if (element instanceof HTMLElement) element.click();
    else element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true })); // in a drawing
  });
}

/** Runs the click so that a form for a new tab opens in this one, and a link for a named window in a new tab. */
export function inRightTab(element: Element, click: () => void): void {
  const submitter = submitterOf(element);
  const opener = submitter ?? element.closest("a, area");
  const attribute = submitter ? "formtarget" : "target";
  const before = opener?.getAttribute(attribute) ?? null;
  const formTarget = submitter && own(submitter.form!, "getAttribute").call(submitter.form, "target");
  const target = before ?? formTarget ?? document.querySelector("base[target]")?.getAttribute("target") ?? "";
  if (!opener || target === "" || /^_(self|top|parent)$/i.test(target) || hasFrame(target)) return click();

  // A named window could be one that is open already, and then nobody could see where the page went.
  opener.setAttribute(attribute, submitter ? "_self" : "_blank");
  click();
  if (before === null) opener.removeAttribute(attribute);
  else opener.setAttribute(attribute, before);
}

function hasFrame(name: string): boolean {
  return Array.from(document.querySelectorAll("iframe, frame")).some((frame) => frame.getAttribute("name") === name);
}
