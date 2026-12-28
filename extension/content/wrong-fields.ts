// Finds the fields that the browser won't send, and why. The browser's own message isn't used: a page can write it, and it can
// have in it what was typed.
import type { Expected } from "../../shared/refusals.ts";
import { numberOf } from "./describe.ts";

const MAX_FIELDS = 20; // so that a page can't make the answer very long

export function wrongFields(elements: Element[]): { localId: number; expects: Expected }[] {
  const wrong = elements.filter((element) => {
    return (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) &&
      element.willValidate && !element.validity.valid;
  }) as HTMLInputElement[]; // the other two kinds have what is used here too
  // Of round buttons that belong together, only the first counts.
  const first = wrong.filter((one, i) => one.type !== "radio" || wrong.findIndex(({ type, name }) => type === "radio" && name === one.name) === i);
  return first.slice(0, MAX_FIELDS).map((field) => ({ localId: numberOf(field), expects: whatItExpects(field) }));
}

function whatItExpects({ type, validity }: HTMLInputElement): Expected {
  if (validity.badInput) return type === "number" ? "number" : "date"; // it has something in it, so this comes before "missing"
  if (validity.valueMissing) return "missing";
  if (validity.typeMismatch) return type === "email" ? "email" : "address";
  if (validity.patternMismatch) return "format";
  if (validity.tooShort) return "too_short";
  if (validity.tooLong) return "too_long";
  if (validity.rangeUnderflow) return "too_low";
  if (validity.rangeOverflow) return "too_high";
  if (validity.stepMismatch) return "step";
  return "other";
}
