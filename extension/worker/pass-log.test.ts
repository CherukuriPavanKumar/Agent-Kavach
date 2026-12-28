import { test } from "node:test";
import assert from "node:assert/strict";
import { refuse } from "../../shared/refusals.ts";
import { memoryStore } from "./memory-store.ts";
import { createPassLog } from "./pass-log.ts";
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
  await log.add(entry({ sent: page("Hello [MY_NAME], or [MY_NAME], at [EMAIL_1]. Order 58213") }), "p1");
  await log.add(entry({ time: 2, tool: "click", unasked: "form", button: "Add to cart", sent: refuse("pass_ended") }), "p1");
  assert.deepEqual(await log.of("p1"), [
    { time: 1, tool: "read_page", site: "https://shop.example", outcome: "ok", passId: "p1", masked: { MY_NAME: 2, EMAIL_1: 1 } },
    { time: 2, tool: "click", site: "https://shop.example", outcome: "ok", unasked: "form", button: "Add to cart", passId: "p1", masked: {} },
  ]);
  assert.doesNotMatch(session.text(), /58213|Hello/); // nothing of the page itself
});

test("a new pass starts a new log", async () => {
  const log = createPassLog(memoryStore());
  await log.add(entry(), "p1");
  await log.add(entry({ time: 2 }), "p2");
  assert.deepEqual(await log.of("p1"), []);
  assert.equal((await log.of("p2")).length, 1);
});
