import { test } from "node:test";
import assert from "node:assert/strict";
import { codeRoom, type FieldWords } from "./code-field.ts";

type Changes = Partial<Omit<FieldWords, "words">> & { words?: string };
const room = ({ words = "", ...changes }: Changes) => codeRoom({ type: "text", autocomplete: "", maxLength: -1, words: [words], ...changes });

test("a field that is clearly for a one-time code", () => {
  assert.equal(room({ autocomplete: "one-time-code" }), 8);
  assert.equal(room({ autocomplete: "one-time-code", words: "Security code" }), 8); // the page itself says it
  assert.equal(room({ autocomplete: "section-login one-time-code", maxLength: 6 }), 6);
  for (const words of ["Verification code", "otp", "loginOtp", "totp_code", "Code", "Enter code", "2FA code", "Authentication code", "6-digit code", "Enter the 6-digit code", "Enter your code", "Enter verification code", "Your login code"]) {
    assert.equal(room({ words, maxLength: 6 }), 6, words);
    assert.equal(room({ words, maxLength: 6, type: "tel" }), 6, words);
  }
});

test("any other field", () => {
  for (const words of ["Search", "Phone", "Promo code", "promoCode", "Postal code", "Postcode", "Country code", "Card verification code", "Security code (CVC)", "Gift code", "Code of conduct", "Enter product code", "Your order code", "Your booking code", "Enter tracking code", "Your member code", "8 digit account number", "6 digit customer number", "Enter your PIN code", ""]) {
    assert.equal(room({ words, maxLength: 6 }), 0, words);
  }
  assert.equal(codeRoom({ type: "text", autocomplete: "", maxLength: 6, words: ["Code", "promo"] }), 0); // the name says more than the label
  assert.equal(room({ words: "Verification code" }), 0); // it takes a text of any length, so it isn't clear enough
  assert.equal(room({ words: "Verification code", maxLength: 100 }), 0);
  assert.equal(room({ autocomplete: "one-time-code", maxLength: 1 }), 0); // one box for each digit
  for (const type of ["password", "search", "email", "url", "textarea", "editable"]) {
    assert.equal(room({ autocomplete: "one-time-code", type }), 0, type);
  }
});
