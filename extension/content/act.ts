// Clicks things on the page. Each time it first checks that nothing has changed since the worker decided.
import type { ClickTarget } from "../content-messages.ts";
import { describe, elementOf, tidy, visibleText } from "./describe.ts";
import { formFacts, own, submitterOf } from "./forms.ts";

/** Gives null if it is gone, can't be seen, or is no longer something to click. */
export function describeClick(localId: number): ClickTarget | null {
  const element = elementOf(localId);
  const item = element && describe(element);
  if (!item || (item.type !== "link" && item.type !== "button")) return null;
  const form = formFacts(element);
  return {
    kind: item.type,
    label: item.label,
    words: tidy([visibleText(element), element.textContent, element.getAttribute("title")].join(" ")),
    disabled: item.disabled ?? false,
    ...form,
    goesTo: form.goesTo ?? element.closest("a, area")?.getAttribute("href") ?? null,
  };
}

/** Answers whether it will click, and only then clicks, because a click can unload the page. */
export function clickItem(localId: number, expected: ClickTarget, answer: (willClick: boolean) => void): void {
  const now = describeClick(localId);
  if (!now || !isSame(now, expected)) return answer(false);
  answer(true);
  const element = elementOf(localId)!;
  inThisTab(element, () => {
    if (element instanceof HTMLElement) element.click();
    else element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true })); // in a drawing
  });
}

function isSame<T extends object>(now: T, expected: T): boolean {
  return Object.entries(now).every(([name, value]) => value === expected[name as keyof T]);
}

/** Runs the click so that a link or form for a new tab opens in this one. */
function inThisTab(element: Element, click: () => void): void {
  const submitter = submitterOf(element);
  const opener = submitter ?? element.closest("a, area");
  const attribute = submitter ? "formtarget" : "target";
  const before = opener?.getAttribute(attribute) ?? null;
  const formTarget = submitter && own(submitter.form!, "getAttribute").call(submitter.form, "target");
  const target = before ?? formTarget ?? document.querySelector("base[target]")?.getAttribute("target") ?? "";
  if (!opener || target === "" || /^_(self|top|parent)$/i.test(target) || hasFrame(target)) return click();

  opener.setAttribute(attribute, "_self");
  click();
  if (before === null) opener.removeAttribute(attribute);
  else opener.setAttribute(attribute, before);
}

function hasFrame(name: string): boolean {
  return Array.from(document.querySelectorAll("iframe, frame")).some((frame) => frame.getAttribute("name") === name);
}
