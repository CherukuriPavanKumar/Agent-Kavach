import { test } from "node:test";
import assert from "node:assert/strict";
import { decideClick, type ClickFacts } from "./click-rules.ts";

const button = (label: string, more: Partial<ClickFacts> = {}): ClickFacts => ({
  kind: "button", label, words: label, goesTo: null, submits: false, formWords: "", pageWords: "", plainSearch: false, kavachLogin: false,
  ...more,
});
const link = (label: string, goesTo: string | null = "/page"): ClickFacts => ({ ...button(label), kind: "link", goesTo });
const submit = (label: string, more: Partial<ClickFacts> = {}) => button(label, { submits: true, ...more });

const asks = (facts: ClickFacts, why: string) => assert.deepEqual(decideClick(facts), { ask: true, why }, facts.label);
const doesNotAsk = (facts: ClickFacts) => assert.deepEqual(decideClick(facts), { ask: false }, facts.label);

test("asks for a risky word, as a whole word", () => {
  for (const label of ["Delete account", "Place order", "PAY NOW", "pay-now", "Confirm", "De\u00ADlete", "delete_forever"]) {
    asks(button(label), "risky_word");
  }
  for (const label of ["Postcode lookup", "Show more", "Reorder", "Display", "Cancel"]) doesNotAsk(button(label));
});

test("a link asks only when it starts with a risky word", () => {
  asks(link("Delete"), "risky_word");
  asks(link("🗑 Delete"), "risky_word");
  for (const label of ["Blog posts", "How to delete an app", "Orders", ""]) doesNotAsk(link(label));
});

test("a link that goes nowhere is really a button", () => {
  for (const goesTo of [null, "#", "javascript:void(0)", " JavaScript:remove()"]) asks(link("Permanently delete", goesTo), "risky_word");
  for (const goesTo of ["/help", "#delete", "https://shop.example"]) doesNotAsk(link("How to delete", goesTo));
});

test("words of two elements that touch are still two words", () => {
  asks(button("Delete\u2060account"), "risky_word");
  asks(button("De\u2060lete"), "risky_word");
});

test("looks at everything written on it, not only the label", () => {
  asks(button("Item 3", { words: "Delete" }), "risky_word");
  asks({ ...link("Item 3"), words: "Delete" }, "risky_word");
});

test("asks before submitting a form, except a plain search", () => {
  asks(submit("Continue"), "submits_form");
  asks(submit("Go", { formWords: "Transfer money" }), "risky_word");
  doesNotAsk(submit("Search", { plainSearch: true }));
  doesNotAsk(button("Show more", { formWords: "Transfer money" })); // it doesn't submit that form
});

test("asks for a button that can't be read", () => {
  asks(button(""), "no_label");
  asks(button("✕"), "no_label");
  doesNotAsk(button("✕", { words: "Close ✕" }));
});

test("doesn't ask for a login Kavach has just filled", () => {
  for (const label of ["Sign in", "Submit", "", "Continue"]) doesNotAsk(submit(label, { kavachLogin: true }));
});

test("still asks when a form with a password does more than log in", () => {
  // Some sites ask for the password again before something serious.
  asks(submit("Delete my account", { kavachLogin: true }), "risky_word");
  asks(submit("Continue", { kavachLogin: true, formWords: "Transfer money" }), "risky_word");
});

test("a page about deleting something asks, even when its form looks like a login", () => {
  const login = { ...button("Continue"), submits: true, kavachLogin: true };
  for (const pageWords of ["Delete your account", "Account deletion · Settings", "Close account", "Confirm access"]) {
    asks({ ...login, pageWords }, "risky_word");
  }
  // Words that are in the names of ordinary sites and pages don't.
  for (const pageWords of ["Log in - The Daily Post", "Sign in · Order pizza", "Share photos"]) doesNotAsk({ ...login, pageWords });
});
