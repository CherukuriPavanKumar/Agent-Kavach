import { test } from "node:test";
import assert from "node:assert/strict";
import { isStrongEnough, suggestPassphrase } from "./passphrase.ts";

test("a suggested passphrase is five words from the list", () => {
  const list = ["maple", "tiger", "ocean", "violin"];
  for (let i = 0; i < 50; i++) {
    const words = suggestPassphrase(list).split("-");
    assert.equal(words.length, 5);
    for (const word of words) assert.ok(list.includes(word), word);
  }
});

test("random numbers that would favour the first words are thrown away", (t) => {
  // 2^32 isn't a multiple of 3, so the very last number would give "a" one extra chance.
  const numbers = [2 ** 32 - 1, 1, 2, 0, 1, 2];
  t.mock.method(crypto, "getRandomValues", (array: Uint32Array) => {
    array[0] = numbers.shift()!;
    return array;
  });
  assert.equal(suggestPassphrase(["a", "b", "c"]), "b-c-a-b-c");
});

test("a passphrase needs 16 characters, at least 5 of them different", () => {
  assert.equal(isStrongEnough("maple-tiger-ocean"), true);
  assert.equal(isStrongEnough("abcde67890123456"), true); // exactly 16
  assert.equal(isStrongEnough("abcde6789012345"), false); // 15
  assert.equal(isStrongEnough("abcdabcdabcdabcdabcd"), false); // only 4 different
  assert.equal(isStrongEnough("😀😁😂😃😄😅😆😇"), false); // 8 characters, though JavaScript counts 16
});
