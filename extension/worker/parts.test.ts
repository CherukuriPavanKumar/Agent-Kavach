import { test } from "node:test";
import assert from "node:assert/strict";
import { PART_CHARS } from "../../shared/config.ts";
import type { Page, PageItem } from "../../shared/messages.ts";
import { splitPage } from "./parts.ts";

function page(items: PageItem[], rest: Partial<Page> = {}): Page {
  return { address: "https://shop.example/", title: "Shop", note: "Note", vault: [], part: 1, parts: 1, items, ...rest };
}

test("a short page is one part", () => {
  const short = page([{ type: "text", text: "Hello" }]);
  assert.deepEqual(splitPage(short), [short]);
  assert.deepEqual(splitPage(page([])), [page([])]);
});

test("long tab addresses are shortened, in every part", () => {
  const tabs = [{ id: 1, address: `https://shop.example/${"a".repeat(5000)}`, current: true }];
  const parts = splitPage(page([{ type: "text", text: "word ".repeat(20_000) }], { tabs }));
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(part.tabs![0]!.address.length < 1100);
});

test("a long page keeps every item, in order, in parts that fit", () => {
  const items: PageItem[] = Array.from({ length: 3000 }, (_, id) => ({ type: "button", id, label: `Button ${id} "quoted"` }));
  const parts = splitPage(page(items));
  assert.ok(parts.length > 1);
  assert.deepEqual(parts.flatMap((part) => part.items), items);
  assert.deepEqual(parts.map((part) => part.part), parts.map((_, i) => i + 1));
  for (const part of parts) {
    assert.equal(part.parts, parts.length);
    assert.ok(JSON.stringify(part).length < PART_CHARS + 1000);
  }
});

test("a long text is split between words, and labels stay whole", () => {
  const text = "Hello [MY_NAME] and [EMAIL_1] ".repeat(5000).trim();
  const texts = splitPage(page([{ type: "text", text, frame: "https://other.example" }])).flatMap((part) => part.items);
  assert.ok(texts.length > 1);
  assert.equal(texts.map((item) => (item.type === "text" ? item.text : "")).join(" "), text);
  assert.ok(texts.every((item) => item.frame === "https://other.example"));
});

test("nothing a page does can make a part too long", () => {
  const awkward = "\u0001".repeat(100_000); // each of these takes six characters in JSON
  const parts = splitPage(
    page(
      [
        { type: "text", text: awkward },
        { type: "button", id: 1, label: awkward },
        { type: "image", text: awkward },
        { type: "choice", id: 2, label: awkward, selected: awkward, options: Array.from({ length: 9000 }, () => "Town") },
        { type: "choice", id: 3, label: "x", selected: "y", options: [awkward] },
      ],
      { title: awkward, address: `https://shop.example/${"a".repeat(100_000)}` },
    ),
  );
  for (const part of parts) assert.ok(JSON.stringify(part).length < 49_000, String(JSON.stringify(part).length));
});
