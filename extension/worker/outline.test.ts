import { test } from "node:test";
import assert from "node:assert/strict";
import { OUTLINE_OVER_CHARS } from "../../shared/config.ts";
import type { PageItem } from "../../shared/messages.ts";
import { withoutMarks, type MarkedItem, type MarkedPage } from "./marks.ts";
import { isLong, outlineOf, sectionOf } from "./outline.ts";
import { splitPage } from "./parts.ts";

const words = (count: number) => "word ".repeat(count).trim();
const text = (text: string, more: Partial<MarkedItem> = {}): MarkedItem => ({ type: "text", text, ...more }) as MarkedItem;
const heading = (localId: number, title: string, level = 2) => text(title, { mark: { heading: { documentId: "D", localId, level } } });

function page(items: MarkedItem[]): MarkedPage {
  return { address: "https://shop.example/", title: "Shop", note: "Note", vault: [], part: 1, parts: 1, items };
}
const headingsIn = (items: MarkedItem[]) => outlineOf(page(items))?.map(({ entry }) => entry.heading);

test("a page is long from just over the limit, and Kavach's own marks don't count", () => {
  const size = JSON.stringify(page([text("")])).length;
  const exactly = [text("x".repeat(OUTLINE_OVER_CHARS - size))];
  assert.equal(isLong(page(exactly)), false);
  assert.equal(isLong(page([{ ...exactly[0]!, mark: { form: "D 1" } }])), false);
  assert.equal(isLong(page([text("x".repeat(OUTLINE_OVER_CHARS - size + 1))])), true);
});

test("one entry for each section, with its size and what is in it", () => {
  const form = { mark: { form: "D 9" } };
  const tea: MarkedItem[] = [
    heading(2, "Tea", 3),
    text(words(2000)),
    { type: "link", id: 1, label: "More" },
    { type: "field", id: 2, label: "City", state: "empty", ...form },
    { type: "checkbox", id: 3, label: "Express", checked: false, ...form },
    { type: "button", id: 4, label: "Send", ...form },
    { type: "button", id: 5, label: "Other form", mark: { form: "D 10" } },
  ];
  const intro = [text("Welcome"), text("to the shop")];
  const coffee = [heading(1, "Coffee"), text(words(2000))];
  const sizeOf = (items: MarkedItem[]) => JSON.stringify(withoutMarks(page(items)).items).length; // as the agent would get it
  assert.deepEqual(outlineOf(page([...intro, ...coffee, ...tea])), [
    { entry: { heading: "Welcome to the shop", characters: sizeOf(intro) }, start: { documentId: "D", localId: 0 } },
    { entry: { heading: "Coffee", level: 2, characters: sizeOf(coffee) }, start: { documentId: "D", localId: 1 } },
    {
      entry: { heading: "Tea", level: 3, characters: sizeOf(tea), links: 1, buttons: 2, fields: 2, forms: 2 },
      start: { documentId: "D", localId: 2 },
    },
  ]);
});

test("a heading made of several items is one heading, and a long one is shortened", () => {
  const mark = { heading: { documentId: "D", localId: 1, level: 2 } };
  const items: MarkedItem[] = [text("History", { mark }), { type: "link", id: 1, label: "edit", mark }, text(words(2000)), heading(2, "x".repeat(500)), text(words(2000))];
  const [first, second] = headingsIn(items)!;
  assert.equal(first, "History edit");
  assert.ok(second!.length < 120 && second!.endsWith("…"));
});

test("with too many headings, only the bigger ones are listed, and nothing is lost", () => {
  const chapters = Array.from({ length: 10 }, (_, chapter) => [
    heading(chapter * 100 + 1, `Chapter ${chapter}`, 1),
    ...Array.from({ length: 30 }, (_, i) => [heading(chapter * 100 + i + 2, `Detail ${chapter}.${i}`, 3), text(words(20))]).flat(),
  ]).flat();
  assert.deepEqual(headingsIn(chapters), Array.from({ length: 10 }, (_, i) => `Chapter ${i}`));
  const parts = outlineOf(page(chapters))!.map(({ start }) => sectionOf(page(chapters), start!)!.items);
  assert.deepEqual(parts.flat(), chapters);
});

test("an outline is at most half as long as the page, and never a long page itself", () => {
  const many = Array.from({ length: 2000 }, (_, i) => [heading(i + 1, `Heading ${i} ${words(30)}`), text(words(60))]).flat();
  for (const count of [2000, 200, 40]) {
    const some = page(many.slice(0, count * 2));
    const size = JSON.stringify(outlineOf(some)!.map(({ entry }) => entry)).length;
    assert.ok(size <= Math.min(JSON.stringify(withoutMarks(some)).length / 2, OUTLINE_OVER_CHARS), `${count}: ${size}`);
  }
  assert.equal(outlineOf(page(many.slice(0, 80)))!.length, 40); // these all fit
});

test("without useful headings there is one entry for each part, with its first words", () => {
  const items = Array.from({ length: 100 }, (_, i) => [text(`Row ${i}`), text(words(200))]).flat();
  for (const some of [items, [heading(1, "The only one", 1), ...items]]) {
    const parts = splitPage(page(some));
    assert.ok(parts.length > 3);
    const outline = outlineOf(page(some))!;
    assert.deepEqual(outline.map(({ entry }) => entry.part), parts.map(({ part }) => part));
    outline.forEach(({ entry, start }, i) => {
      assert.equal(start, undefined);
      const [first] = parts[i]!.items as Extract<PageItem, { type: "text" }>[];
      assert.ok(entry.heading.startsWith(first!.text.slice(0, 90)), entry.heading);
    });
  }
});

test("no outline if it would have only one entry: the page itself is more useful", () => {
  assert.equal(outlineOf(page([text(words(4000))])), null);
  assert.equal(outlineOf(page([heading(1, "The only one"), text(words(4000))])), null);
});

test("first words come from one site only, and say which", () => {
  const frame = "https://ads.example";
  const outline = outlineOf(page([text("Sale", { frame }), text("Hello"), heading(1, "One"), text(words(2000)), heading(2, "Two"), text(words(2000))]))!;
  assert.deepEqual(outline[0]!.entry, { heading: "Sale", frame, characters: outline[0]!.entry.characters });
});

test("a section goes from its heading to the next one", () => {
  const before = [text("Before")];
  const one = [heading(1, "One"), text(words(2000))];
  const two = [heading(2, "Two"), text(words(2000)), text("The end")];
  const whole = page([...before, ...one, ...two]);
  assert.deepEqual(sectionOf(whole, { documentId: "D", localId: 0 })!.items, before);
  assert.deepEqual(sectionOf(whole, { documentId: "D", localId: 1 })!.items, one);
  assert.deepEqual(sectionOf(whole, { documentId: "D", localId: 2 }), { ...whole, items: two });
  assert.equal(sectionOf(whole, { documentId: "D", localId: 3 }), null);
  assert.equal(sectionOf(whole, { documentId: "loaded again", localId: 1 }), null);
  assert.equal(sectionOf(whole, { documentId: "loaded again", localId: 0 }), null);
  assert.equal(sectionOf(page([]), { documentId: "D", localId: 0 }), null);
});
