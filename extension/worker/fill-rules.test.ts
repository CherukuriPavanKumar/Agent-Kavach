import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLabelFill, checkVaultFill, isKavachLogin, parseValue, type FieldFacts, type LastFill } from "./fill-rules.ts";

test("values", () => {
  assert.deepEqual(parseValue("{{vault:shop.password}}"), { kind: "vault", name: "shop", part: "password" });
  assert.deepEqual(parseValue("{{vault:my-shop.username}}"), { kind: "vault", name: "my-shop", part: "username" });
  assert.deepEqual(parseValue("{{vault:shop.code}}"), { kind: "vault", name: "shop", part: "code" });
  for (const label of ["MY_EMAIL", "MY_EMAIL_2", "EMAIL_1", "PASSWORD", "HIDDEN"]) {
    assert.deepEqual(parseValue(`[${label}]`), { kind: "label", label });
  }
  for (const text of ["hello", "", "PASSWORD", "my_name", "EMAIL", "[BUG] It crashes", "[x] done", "a[0]"]) {
    assert.deepEqual(parseValue(text), { kind: "text", text });
  }
});

test("a label or reference that isn't the whole value is refused, never typed", () => {
  const bad = [
    "mail me at [MY_EMAIL]", "[MY_EMAIL] ", "[ MY_EMAIL ]", "[my_email]", "[EMAIL_1][EMAIL_2]", "x [HIDDEN]",
    "{{vault:shop.password}}!", "{{vault:shop.pin}}", "{{vault:shop}}", "{{ vault:shop.password }}", "{{VAULT:shop.password}}",
    // An agent sometimes forgets the brackets. Typing these words would look as if it had worked.
    "MY_EMAIL", "MY_NAME_2", "EMAIL_1", " MY_PHONE ", "vault:shop.password", "{vault:shop.username}",
  ];
  for (const value of bad) assert.deepEqual(parseValue(value), { kind: "bad" }, value);
});

const SHOP = "https://shop.example";
const field: FieldFacts = { inputType: "password", editable: true, visible: true, frameOrigin: SHOP, outerOrigins: [], codeRoom: 0 };
const password = (changes: Partial<FieldFacts>) => checkVaultFill("password", [SHOP], { ...field, ...changes });
const username = (changes: Partial<FieldFacts>) => checkVaultFill("username", [SHOP], { ...field, inputType: "email", ...changes });

test("a code goes only into a code field that has room for it, on a site its login allows", () => {
  const code = (changes: Partial<FieldFacts>, digits = 6) => {
    return checkVaultFill("code", [SHOP], { ...field, inputType: "text", codeRoom: 6, ...changes }, digits);
  };
  assert.equal(code({}), null);
  assert.equal(code({ codeRoom: 8 }, 8), null);
  assert.equal(code({}, 8), "wrong_field"); // it would be cut off
  assert.equal(code({ codeRoom: 0 }), "wrong_field");
  assert.equal(code({ visible: false }), "wrong_field");
  assert.equal(code({ editable: false }), "wrong_field");
  assert.equal(code({ frameOrigin: "https://sh0p.example" }), "wrong_site");
  assert.equal(code({ outerOrigins: ["https://evil.example"] }), "other_site_frame");
  // And nothing else goes in there.
  assert.equal(checkVaultFill("password", [SHOP], { ...field, inputType: "text", codeRoom: 6 }), "wrong_field");
});

test("a password goes only into a visible password field on a site its login allows", () => {
  assert.equal(password({}), null);
  assert.equal(password({ outerOrigins: [SHOP] }), null); // in a frame of the same site
  for (const frameOrigin of ["https://sh0p.example", "https://www.shop.example", "http://shop.example", "https://shop.example:8443"]) {
    assert.equal(password({ frameOrigin }), "wrong_site", frameOrigin);
  }
  assert.equal(password({ frameOrigin: "null" }), "other_site_frame"); // it has no site of its own
  assert.equal(password({ outerOrigins: ["https://evil.example"] }), "other_site_frame");
  assert.equal(password({ outerOrigins: ["https://evil.example", SHOP] }), "other_site_frame"); // one in between
  assert.equal(password({ frameOrigin: "https://evil.example", outerOrigins: [SHOP] }), "other_site_frame");
  for (const inputType of ["text", "textarea", "editable", "email"]) assert.equal(password({ inputType }), "wrong_field");
  assert.equal(password({ visible: false }), "wrong_field");
  assert.equal(password({ editable: false }), "wrong_field");
});

test("a username follows the same rules, but goes into a text or email field", () => {
  assert.equal(username({}), null);
  assert.equal(username({ inputType: "text" }), null);
  for (const inputType of ["password", "textarea", "search", "editable"]) assert.equal(username({ inputType }), "wrong_field");
  assert.equal(username({ frameOrigin: "https://sh0p.example" }), "wrong_site");
  assert.equal(username({ outerOrigins: ["https://evil.example"] }), "other_site_frame");
});

test("a label goes into a text field on a site where its value was seen", () => {
  const label = (seenOn: string[], changes: Partial<FieldFacts> = {}) =>
    checkLabelFill(seenOn, { ...field, inputType: "text", ...changes });
  assert.equal(label([SHOP]), null);
  assert.equal(label([SHOP], { inputType: "textarea" }), null);
  assert.equal(label(["null"], { frameOrigin: "null" }), "other_site_frame");
  assert.equal(label([]), "new_site");
  assert.equal(label(["https://other.example"]), "new_site");
  assert.equal(label([SHOP], { outerOrigins: ["https://evil.example"] }), "other_site_frame");
  for (const changes of [{ inputType: "file" }, { inputType: "password" }, { editable: false }, { visible: false }]) {
    assert.equal(label([], changes), "wrong_kind"); // so you are never asked about a fill that can't happen
  }
});

const click = {
  documentId: "D", formId: 7, passwordFields: 1, newPassword: false, submitsTo: SHOP, choices: [1, 2], label: "Sign in", around: [],
};

test("a login Kavach has just filled", () => {
  const lastFill: LastFill = { documentId: "D", formId: 7, loginId: "L", sites: [SHOP], fields: [1, 2], parts: ["username", "password"] };
  assert.equal(isKavachLogin(click, lastFill), true);
  assert.equal(isKavachLogin(click, null), false);
  for (const change of [
    { documentId: "E" }, { formId: 8 }, { formId: null }, { passwordFields: 0 }, { passwordFields: 2 },
    { newPassword: true }, { choices: [1, 2, 3] }, { submitsTo: "https://evil.example" }, { submitsTo: "null" }, { submitsTo: null },
  ]) {
    assert.equal(isKavachLogin({ ...click, ...change }, lastFill), false, JSON.stringify(change));
  }
});

test("the first page of a login, with only the username", () => {
  const next = { ...click, passwordFields: 0, choices: [1], label: "Next" };
  const lastFill: LastFill = { documentId: "D", formId: 7, loginId: "L", sites: [SHOP], fields: [1], parts: ["username"] };
  for (const label of ["Next", "continue", "Log in", "Login", "SIGN IN", "Submit"]) {
    assert.equal(isKavachLogin({ ...next, label }, lastFill), true, label);
  }
  for (const label of ["", "Subscribe", "Next: pay", "Sign up", "Email", "Nächste"]) {
    assert.equal(isKavachLogin({ ...next, label }, lastFill), false, label);
  }
  for (const change of [
    { documentId: "E" }, { formId: 8 }, { choices: [1, 2] }, { choices: [2] }, { choices: [] }, { submitsTo: "https://evil.example" },
    { around: ["deleting" as const] }, { around: ["paying" as const] }, { around: ["security" as const] },
  ]) {
    assert.equal(isKavachLogin({ ...next, ...change }, lastFill), false, JSON.stringify(change));
  }
  // A page can turn its password field into a text field. That is no username page.
  assert.equal(isKavachLogin(next, { ...lastFill, parts: ["password"] }), false);
  assert.equal(isKavachLogin(next, { ...lastFill, parts: ["username", "password"] }), false);
});
