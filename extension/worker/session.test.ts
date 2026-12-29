import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryStore } from "./memory-store.ts";
import { createAgentSession } from "./session.ts";

function start() {
  const local = memoryStore();
  const forgotten: (string | null)[] = []; // which session was still known when Kavach forgot
  const open = (session = memoryStore()) => {
    const agent = createAgentSession({ local, session });
    return { agent, arrive: (id: string) => agent.arrive(id, async () => void forgotten.push(await agent.id())) };
  };
  return { forgotten, open };
}

test("a new agent session makes Kavach forget the last one, before it counts as arrived", async () => {
  const { open, forgotten } = start();
  const { agent, arrive } = open();
  assert.equal(await agent.id(), null);
  assert.equal(await agent.hasMet(), false);
  assert.equal(await arrive("a"), "new");
  assert.equal(await agent.id(), "a");
  assert.equal(await agent.hasMet(), true);
  await agent.note("hadPass", true);
  assert.equal(await arrive("a"), "same");
  assert.equal(await agent.had("hadPass"), true);
  assert.equal(await arrive("b"), "new");
  assert.equal(await agent.had("hadPass"), false);
  assert.deepEqual(forgotten, [null, "a"]);
});

test("after a browser restart, the same agent session is recognised", async () => {
  const { open, forgotten } = start();
  const before = open();
  await before.arrive("a");
  await before.agent.note("hadPass", true);

  const after = open(); // a new, empty memory
  assert.equal(await after.agent.id(), null);
  assert.equal(await after.agent.hasMet(), true); // so nobody is taken for a new user again
  assert.equal(await after.arrive("a"), "same_but_memory_lost");
  assert.equal(await after.agent.had("hadPass"), true);
  assert.equal(await after.agent.id(), "a");
  assert.equal(await after.arrive("a"), "same");
  assert.deepEqual(forgotten, [null]);
});

test("if forgetting fails, the session hasn't arrived", async () => {
  const { agent, arrive } = start().open();
  await arrive("a");
  await assert.rejects(agent.arrive("b", () => Promise.reject(new Error("stopped"))));
  assert.equal(await agent.id(), "a");
  assert.equal(await arrive("b"), "new"); // so it is forgotten the next time
});
