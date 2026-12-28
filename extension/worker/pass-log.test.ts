import { test } from "node:test";
import assert from "node:assert/strict";
import { refuse } from "../../shared/refusals.ts";
import { memoryStore } from "./memory-store.ts";
import { createPassLog, MAX_ENTRIES } from "./pass-log.ts";
import type { RecordEntry } from "./record.ts";

const page = (text: string): RecordEntry["sent"] => ({
  ok: true, tool: "read_page",
  page: { address: "https://shop.example/", title: "Shop", note: "", vault: [], part: 1, parts: 1, items: [{ type: "text", text }] },
});
const entry = (more: Partial<RecordEntry> = {}): RecordEntry => ({
  time: 1, tool: "read_page", site: "https://shop.example", outcome: "ok", sent: page("Hello"), ...more,
});

test("keeps what happened, and only counts what was hidden", async () => {
  const session = memoryStore();
  const log = createPassLog(session);
  await log.add(entry({ sent: page("Hello [MY_NAME], or [MY_NAME], at [EMAIL_1] and [EMAIL_22]. Code [CODE_3]. Order 58213") }), "p1");
  await log.add(entry({ time: 2, tool: "click", unasked: "form", button: "Add to cart", sent: refuse("pass_ended") }), "p1");
  assert.deepEqual(await log.of("p1"), [
    { time: 1, tool: "read_page", site: "https://shop.example", outcome: "ok", passId: "p1", masked: { MY_NAME: 2, EMAIL: 2, CODE: 1 } },
    { time: 2, tool: "click", site: "https://shop.example", outcome: "ok", unasked: "form", button: "Add to cart", passId: "p1", masked: {} },
  ]);
  assert.doesNotMatch(session.text(), /58213|Hello/); // nothing of the page itself
});

test("Kavach's own words aren't counted as something that was hidden", async () => {
  const log = createPassLog(memoryStore());
  await log.add(entry({ tool: "fill", outcome: "bad_value", sent: refuse("bad_value") }), "p1");
  await log.add(entry({ outcome: "nothing_opened", sent: { ...refuse("nothing_opened"), stillOn: "https://[MY_NAME].example/" } }), "p1");
  assert.deepEqual((await log.of("p1")).map(({ masked }) => masked), [{}, { MY_NAME: 1 }]);
});

test("a new pass starts a new log", async () => {
  const log = createPassLog(memoryStore());
  await log.add(entry(), "p1");
  await log.add(entry({ time: 2 }), "p2");
  assert.deepEqual(await log.of("p1"), []);
  assert.equal((await log.of("p2")).length, 1);
});

test("says when it is full, or can't be written, so that the pass can end before anything goes missing", async () => {
  const session = memoryStore();
  const log = createPassLog(session);
  await session.set("passLog", Array(MAX_ENTRIES - 2).fill({ passId: "p1" }));
  assert.equal(await log.add(entry(), "p1"), true);
  assert.equal(await log.add(entry(), "p1"), false); // this one is still kept
  assert.equal((await log.of("p1")).length, MAX_ENTRIES);

  const full = createPassLog({ ...memoryStore(), set: () => Promise.reject(new Error("QUOTA_BYTES")) });
  assert.equal(await full.add(entry(), "p1"), false);
});
