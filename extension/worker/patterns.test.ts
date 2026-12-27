import { test } from "node:test";
import assert from "node:assert/strict";
import { findPatterns } from "./patterns.ts";

/** What was found, such as "EMAIL help@shop.example". */
function found(text: string): string[] {
  return findPatterns(text).map(({ kind, start, end }) => `${kind} ${text.slice(start, end)}`);
}

test("finds emails, phone numbers, cards and codes", () => {
  assert.deepEqual(found("Write to help@shop.example."), ["EMAIL help@shop.example"]);
  for (const phone of ["+91 98765 43210", "98765 43210", "(040) 2345 6789", "+1 (555) 010-9999", "555.010.9999", "+4712345678", "+33 6 12 34 56 78", "040 - 23456789"]) {
    assert.deepEqual(found(`Call ${phone}, please`), [`PHONE ${phone}`]);
  }
  for (const card of ["4242 4242 4242 4242", "4242-4242-4242-4242", "378282246310005"]) {
    assert.deepEqual(found(`Card ${card}.`), [`CARD ${card}`]);
  }
  assert.deepEqual(found("Key: sk_live_9fJ2kLm8Qx7TzR4bWc1N"), ["CODE sk_live_9fJ2kLm8Qx7TzR4bWc1N"]);
});

test("leaves ordinary numbers and words alone", () => {
  const ordinary = [
    "#58213", "2026-12-26", "₹1,499", "12:30", "4242", "internationalization", "Order OD9876543210",
    "2026-12-26 12:30", "26-12-2026 10:15", "12.26.2026 10:15", "Room 12, floor 3", "@handle",
    "1 2 3 4 5 6 7 8 9 10", "0 1 1 2 3 5 8 13 21 34",
  ];
  for (const text of ordinary) assert.deepEqual(found(text), [], text);
});

test("finds numbers that stand next to other numbers", () => {
  assert.deepEqual(found("4242 4242 4242 4242 12/29 123"), ["CARD 4242 4242 4242 4242"]);
  assert.deepEqual(found("98765 43210 98765 43211"), ["PHONE 98765 43210", "PHONE 98765 43211"]);
  assert.deepEqual(found("a@b.example,+91 98765 43210"), ["EMAIL a@b.example", "PHONE +91 98765 43210"]);
});

test("a code that contains a phone number is hidden whole", () => {
  assert.deepEqual(found("ref-9876543210-abcdefgh"), ["CODE ref-9876543210-abcdefgh"]);
});

test("a very long page doesn't take long", () => {
  const started = Date.now();
  for (const piece of ["a", "1", "1 ", "a1", "a@", "a.", "+", "("]) findPatterns(piece.repeat(200_000 / piece.length));
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
});
