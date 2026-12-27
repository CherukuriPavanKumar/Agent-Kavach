import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { createQueue } from "./in-turn.ts";

test("jobs run one after another, in order, even after one fails", async () => {
  const inTurn = createQueue();
  const events: string[] = [];
  const job = (name: string, ms: number) => async () => {
    events.push(`${name} starts`);
    await sleep(ms);
    events.push(`${name} ends`);
    if (name === "b") throw new Error("b failed");
    return name;
  };
  const results = await Promise.allSettled([inTurn(job("a", 20)), inTurn(job("b", 10)), inTurn(job("c", 0))]);
  assert.deepEqual(events, ["a starts", "a ends", "b starts", "b ends", "c starts", "c ends"]);
  assert.deepEqual(results.map((result) => result.status), ["fulfilled", "rejected", "fulfilled"]);
});
