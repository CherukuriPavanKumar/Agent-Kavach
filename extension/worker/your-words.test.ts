import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyWords, findYourWords, noteYourText, type YourWords } from "./your-words.ts";

/** Notes texts as if each was typed in a field of its own. */
async function typed(...texts: string[]): Promise<YourWords> {
  const words = emptyWords();
  for (const [i, text] of texts.entries()) await noteYourText(words, `field ${i}`, text);
  return words;
}
/** Types a text one letter after the other, as a person does. */
async function typeInto(words: YourWords, field: string, text: string) {
  for (let i = 1; i <= text.length; i++) await noteYourText(words, field, text.slice(0, i));
}
/** The parts of a text that are found. */
async function found(words: YourWords, text: string): Promise<string[]> {
  return (await findYourWords(words, text)).map(({ start, end }) => text.slice(start, end));
}

test("finds what you typed, whatever its case, spacing and punctuation", async () => {
  const words = await typed("my secret 123");
  for (const text of ["my secret 123", "My  Secret 123", "my-secret-123", "mysecret123", "MY_SECRET\n123"]) {
    assert.deepEqual(await found(words, `You typed ${text}.`), [text], text);
  }
  assert.deepEqual(await found(words, "my secret 124, my secret"), []);
  assert.equal((await found(words, "my secret 123 and my secret 123")).length, 2);
});

test("keeps no readable copy, only a keyed fingerprint", async () => {
  const [one, other] = [await typed("maroon-dolphin-7261"), await typed("maroon-dolphin-7261")];
  for (const part of ["maroon", "dolphin", "7261", btoa("maroon-dolphin-7261").slice(0, 12)]) assert.ok(!JSON.stringify(one).includes(part), part);
  assert.notEqual(one.texts[0]!.tag, other.texts[0]!.tag); // each memory has a key of its own
});

test("a text with fewer than 4 letters or digits is left out, because it would hide too much", async () => {
  for (const text of ["", "1", "yes", "a-b-c", "!!!!!!"]) assert.deepEqual((await typed(text)).texts, [], text);
  assert.deepEqual(await found(await typed("4821"), "Your PIN is 4821"), ["4821"]);
});

test("only whole words count, so that a short text doesn't blank out others", async () => {
  assert.deepEqual(await found(await typed("late"), "The latest plate is late"), ["late"]);
});

test("signs at the start and end are hidden too, but nothing else", async () => {
  const words = await typed("!dolphin#9!");
  assert.deepEqual(await found(words, "It is !dolphin#9!."), ["!dolphin#9!"]);
  assert.deepEqual(await found(words, "It is (dolphin#9) now"), ["(dolphin#9)"]);
  assert.deepEqual(await found(await typed("dolphin"), "“dolphin”."), ["dolphin"]);
});

test("while you type on, only the longest text stays", async () => {
  const words = emptyWords();
  await typeInto(words, "a", "order status");
  assert.equal(words.texts.length, 1);
  assert.deepEqual(await found(words, "order status, your order"), ["order status"]);
});

test("what you deleted, replaced or sent stays hidden", async () => {
  const words = emptyWords();
  await typeInto(words, "a", "maroon-dolphin");
  for (const text of ["maroon", "ma", "", "green"]) await noteYourText(words, "a", text);
  assert.deepEqual(await found(words, "maroon-dolphin or green"), ["maroon-dolphin", "maroon", "green"]);
  // A chat empties its box after each message, and the next one starts there.
  await typeInto(words, "chat", "first message");
  await typeInto(words, "chat", "next one");
  assert.deepEqual(await found(words, "first message, next one"), ["first message", "next one"]);
});

test("the same text in two fields stays, also when you type on in one of them", async () => {
  const words = emptyWords();
  await typeInto(words, "a", "dolphin7");
  await typeInto(words, "b", "dolphin7");
  await noteYourText(words, "b", "dolphin77");
  await noteYourText(words, "a", "dolphin78");
  assert.deepEqual(await found(words, "dolphin7 dolphin77 dolphin78"), ["dolphin7", "dolphin77", "dolphin78"]);
});

test("finds it in a very long page quickly", async () => {
  const words = await typed(...Array.from({ length: 200 }, (_, i) => `${i} order ${"status of ".repeat(i % 7)}parcel`));
  const page = Array.from({ length: 5000 }, (_, i) => `Row ${i}: an order of parcel ${i} and more text`).join("\n");
  const started = Date.now();
  assert.deepEqual(await found(words, `${page} 0 order parcel`), ["0 order parcel"]);
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
});
