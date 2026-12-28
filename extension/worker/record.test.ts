import { test } from "node:test";
import assert from "node:assert/strict";
import { refuse } from "../../shared/refusals.ts";
import { memoryStore } from "./memory-store.ts";
import { createRecord, MAX_CHARS, type RecordEntry } from "./record.ts";

const entry = (time: number, sent: RecordEntry["sent"] = refuse("no_page")): RecordEntry => {
  return { time, tool: "read_page", site: "https://shop.example", outcome: "no_page", sent };
};

test("keeps entries in order", async () => {
  const record = createRecord(memoryStore());
  assert.deepEqual(await record.entries(), []);
  await record.addEntry(entry(1));
  await record.addEntry(entry(2));
  assert.deepEqual(await record.entries(), [entry(1), entry(2)]);
});

test("drops the oldest entries when there is too much", async () => {
  const session = memoryStore();
  const record = createRecord(session);
  const big = (time: number) => entry(time, { ok: true, tool: "open_page", address: "a".repeat(MAX_CHARS / 4) });
  for (let time = 1; time <= 6; time++) await record.addEntry(big(time));
  assert.deepEqual((await record.entries()).map(({ time }) => time), [4, 5, 6]);
  assert.ok(session.text().length < MAX_CHARS * 1.1);
});

test("counts bytes, because Chrome does", async () => {
  const session = memoryStore();
  const record = createRecord(session);
  const big = (time: number) => entry(time, { ok: true, tool: "open_page", address: "न".repeat(MAX_CHARS / 4) });
  for (let time = 1; time <= 4; time++) await record.addEntry(big(time));
  assert.deepEqual((await record.entries()).map(({ time }) => time), [4]); // each takes three quarters
});
