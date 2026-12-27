import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClickTarget } from "../content-messages.ts";
import type { AskReason, ClickDecision } from "./click-rules.ts";
import type { Danger } from "./danger.ts";
import { additions, clickInPass, decideInPass, missingFrom, type Pass, type PassClick } from "./pass-rules.ts";

const SHOP = "https://shop.example";
const PAY = "https://pay.example";
const BLOG = "https://blog.example";

const pass = (more: Partial<Pass> = {}): Pass => ({
  id: "p1", session: "s1", goal: "Buy a kettle", started: 0, ends: 1, minutes: 30,
  sites: [SHOP, PAY, BLOG], startSites: [SHOP, PAY], logins: ["shop"], details: ["MY_NAME"], forms: true, messages: false, ...more,
});
const press = (buttonWords: string, more: Partial<PassClick> = {}): PassClick => ({
  kind: "button", site: SHOP, submitsTo: SHOP, hasLabel: true, buttonWords, around: [], message: false, ...more,
});
const sendsForm: ClickDecision = { ask: true, why: "submits_form" };
const risky: ClickDecision = { ask: true, why: "risky_word" };
const fine: ClickDecision = { ask: false };

const asks = (why: AskReason, first: ClickDecision, click: PassClick, inPass = pass()) =>
  assert.deepEqual(decideInPass(first, click, inPass), { ask: true, why }, click.buttonWords);
const sends = (unasked: "form" | "message" | undefined, first: ClickDecision, click: PassClick, inPass = pass()) =>
  assert.deepEqual(decideInPass(first, click, inPass), unasked ? { ask: false, unasked } : { ask: false }, click.buttonWords);

test("what version 1 lets through needs a question only if the button itself says something serious", () => {
  sends(undefined, fine, press("Show more", { submitsTo: null }));
  asks("security", fine, press("Update password", { submitsTo: null }));
  sends(undefined, fine, press("Update password", { kind: "link", submitsTo: null })); // it only leads to a page
  sends(undefined, fine, press("Show more", { submitsTo: null, around: ["paying"] }));
});

test("ordinary forms are sent without a question", () => {
  for (const label of ["Add to cart", "Continue"]) sends("form", sendsForm, press(label));
  for (const label of ["Save", "Checkout"]) sends("form", risky, press(label));
  sends("form", sendsForm, press("Continue", { submitsTo: PAY }));
  sends("form", risky, press("Save", { submitsTo: null })); // a script sends it, so only the page's site is known
});

test("with forms off, everything asks as in version 1", () => {
  asks("submits_form", sendsForm, press("Add to cart"), pass({ forms: false }));
  asks("risky_word", risky, press("Save"), pass({ forms: false, messages: true }));
});

test("paying, deleting and security always ask", () => {
  const all = pass({ forms: true, messages: true });
  asks("paying", risky, press("Place order"), all);
  asks("deleting", risky, press("Remove"), all);
  asks("security", sendsForm, press("Change password"), all);
  for (const danger of ["paying", "deleting", "security"] as Danger[]) asks(danger, sendsForm, press("Continue", { around: [danger] }), all);
  asks("paying", risky, press("Send", { message: true, around: ["paying"] }), all);
});

test("messages need their own choice", () => {
  const withMessages = pass({ messages: true });
  for (const label of ["Send", "Post", "Publish", "Reply", "Share", "Invite", "Ｓｅｎｄ"]) {
    asks("message", risky, press(label));
    sends("message", risky, press(label), withMessages);
  }
  asks("message", risky, press("Submit", { message: true }));
  sends("message", risky, press("Submit", { message: true }), withMessages);
  sends("message", risky, press("Submit", { message: true }), pass({ forms: false, messages: true }));
  sends("form", sendsForm, press("Look up postcode"));
});

test("a button without a label always asks", () => {
  asks("no_label", sendsForm, press("", { hasLabel: false }), pass({ messages: true }));
  asks("no_label", { ask: true, why: "no_label" }, press("", { hasLabel: false, submitsTo: null }));
});

test("only the sites you approved at the start are covered", () => {
  asks("submits_form", sendsForm, press("Continue", { site: BLOG })); // added later
  asks("submits_form", sendsForm, press("Continue", { submitsTo: BLOG }));
  asks("submits_form", sendsForm, press("Continue", { submitsTo: "https://evil.example" }));
  asks("submits_form", sendsForm, press("Continue", { submitsTo: "null" }));
  asks("submits_form", sendsForm, press("Continue", { site: "null" }));
  asks("message", risky, press("Send", { site: BLOG }), pass({ messages: true }));
});

test("a pass never asks less than version 1, unless it says that something was sent without asking", () => {
  const each = <T>(...values: T[]) => values;
  let checked = 0;
  for (const first of each<ClickDecision>(fine, sendsForm, risky, { ask: true, why: "no_label" }))
    for (const buttonWords of each("Continue", "Place order", "Delete", "New password", "Send", ""))
      for (const around of each<Danger[]>([], ["paying"], ["deleting"], ["security"]))
        for (const kind of each<PassClick["kind"]>("link", "button"))
          for (const [site, submitsTo] of each([SHOP, SHOP], [SHOP, null], [SHOP, BLOG], [BLOG, SHOP], ["null", "null"]))
            for (const message of each(true, false))
              for (const [forms, messages] of each([true, true], [true, false], [false, true], [false, false])) {
                const click = press(buttonWords, { kind, site: site!, submitsTo: submitsTo!, message, around, hasLabel: buttonWords !== "" });
                const decision = decideInPass(first, click, pass({ forms, messages }));
                checked++;
                if (!first.ask || decision.ask) continue;
                assert.ok(decision.unasked, JSON.stringify(click));
                assert.ok(decision.unasked === "form" ? forms : messages, JSON.stringify(click));
                assert.ok(around.length === 0 && click.hasLabel && !/order|delete|password/i.test(buttonWords), JSON.stringify(click));
              }
  assert.equal(checked, 4 * 6 * 4 * 2 * 5 * 2 * 4);
});

// ---- From what the page's script says ----

const target = (more: Partial<ClickTarget> = {}): ClickTarget => ({
  kind: "button", label: "Continue", words: "Continue", goesTo: `${SHOP}/next`, submits: true, formWords: "", pageWords: "", plainSearch: false,
  disabled: false, formId: 1, submitsTo: SHOP, invalidForm: false, passwordFields: 0, choices: [], newPassword: false, around: [], message: false,
  ...more,
});

test("reads a click from what the page's script found", () => {
  assert.deepEqual(clickInPass(target(), SHOP), press("Continue · Continue"));
  assert.equal(clickInPass(target({ label: "✕", words: "✕" }), SHOP).hasLabel, false);
  assert.equal(clickInPass(target({ label: "", words: "(Enter)" }), SHOP).hasLabel, false); // Enter, on a form whose button says nothing
  assert.deepEqual(clickInPass(target({ around: ["paying"], message: true }), "null"), {
    ...press("Continue · Continue"), site: "null", around: ["paying"], message: true,
  });
  // A link that goes nowhere runs a script, so it is a button here too.
  assert.equal(clickInPass(target({ kind: "link", goesTo: "#", submits: false, submitsTo: null }), SHOP).kind, "button");
  assert.equal(clickInPass(target({ kind: "link", goesTo: "/help", submits: false, submitsTo: null }), SHOP).kind, "link");
});

// ---- What is in a pass ----

test("says what a pass doesn't cover", () => {
  const one = pass({ sites: [SHOP] });
  assert.deepEqual(missingFrom(one, { sites: [SHOP], logins: ["shop"], details: ["MY_NAME"] }), {});
  assert.deepEqual(missingFrom(one, { sites: [BLOG] }), { sites: [BLOG] });
  assert.deepEqual(missingFrom(one, { sites: [`${SHOP}:8443`] }), { sites: [`${SHOP}:8443`] });
  assert.deepEqual(missingFrom(one, { logins: ["bank"], details: ["MY_NAME", "MY_EMAIL", "MY_EMAIL"] }), { logins: ["bank"], details: ["MY_EMAIL"] });
});

test("a second request can only add sites, logins and details", () => {
  const wanted = { sites: [SHOP, "https://new.example"], logins: [], details: ["MY_EMAIL"], forms: true, messages: true, minutes: 120 };
  assert.deepEqual(additions(pass(), wanted), { sites: ["https://new.example"], details: ["MY_EMAIL"] });
  assert.deepEqual(additions(pass(), { ...wanted, sites: [SHOP], details: [] }), {});
});
