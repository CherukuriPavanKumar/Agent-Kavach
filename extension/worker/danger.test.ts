import { test } from "node:test";
import assert from "node:assert/strict";
import { dangersAround, dangersInAddress, dangersOnButton, type Danger } from "./danger.ts";

function check(find: (text: string) => Danger[], cases: [string, ...Danger[]][]) {
  for (const [text, ...dangers] of cases) assert.deepEqual(find(text), dangers, text);
}

test("words on a button", () => {
  check(dangersOnButton, [
    ["Pay now", "paying"], ["Place order", "paying"], ["Buy", "paying"], ["Continue to payment", "paying"], ["Donate", "paying"],
    ["Delete account", "deleting"], ["Remove", "deleting"], ["Erase all", "deleting"], ["Close my account", "deleting"],
    ["Change password", "security"], ["Update your e-mail", "security"], ["Reset security settings", "security"],
    ["New phone number", "security"], ["Pay and delete", "paying", "deleting"],
    ["Add to cart"], ["Save"], ["Checkout"], ["Continue"], ["Close"], ["Update cart"], ["Payload"], ["Reorder"], ["New phone"], [""],
  ]);
});

test("words around a form", () => {
  check(dangersAround, [
    ["Payment details", "paying"], ["Card number", "paying"], ["Enter the CVV", "paying"], ["Transfer money", "paying"],
    ["Delete your account", "deleting"], ["Account deletion", "deleting"], ["This can't be undone.", "deleting"],
    ["This can’t be undone", "deleting"], ["It cannot be undone", "deleting"], ["Permanently", "deleting"], ["Account closure", "deleting"],
    ["Two-factor sign-in", "security"], ["2FA", "security"], ["Your recovery codes", "security"], ["Add a passkey", "security"],
    ["Update your email address", "security"],
    // These are in the names and texts of ordinary pages.
    ["Your order"], ["Buy it again"], ["Subscribe to our news"], ["Delivery address"], ["Shop closed on Sunday"], ["Postcode"], ["Email"],
  ]);
});

test("the address of a form", () => {
  check(dangersInAddress, [
    ["https://shop.example/account/delete", "deleting"], ["https://shop.example/changePassword", "security"],
    ["https://shop.example/checkout/pay?step=2", "paying"], ["https://shop.example/x?action=delete", "deleting"],
    ["https://shop.example/account/%64elete", "deleting"],
    ["https://pay.example/cart/add"], ["https://shop.example/cart/add"], ["not an address"],
  ]);
});

test("look-alike letters, invisible characters and touching elements don't hide a word", () => {
  for (const text of ["Ｄｅｌｅｔｅ", "De\u00ADlete", "De\u2060lete", "Delete\u2060now"]) {
    assert.deepEqual(dangersOnButton(text), ["deleting"], text);
    assert.deepEqual(dangersAround(text), ["deleting"], text);
  }
});
