import { test } from "node:test";
import assert from "node:assert/strict";
import { UNKNOWN } from "./border-rules.ts";
import { createBorder, MAX_TEXT, MAX_WRITTEN } from "./border.ts";
import { memoryStore } from "./memory-store.ts";
import { createAgentSession } from "./session.ts";
import { createVault } from "./vault.ts";

const A = "https://shop.example";
const B = "https://maps.example";

async function start() {
  const local = memoryStore();
  const open = (session = memoryStore()) => {
    const agent = createAgentSession({ local, session });
    const border = createBorder({ session, agent });
    const vault = createVault({ local, session, now: Date.now });
    return { session, border, vault, arrive: (id: string) => agent.arrive(id, border.forgetSession) };
  };
  const first = open();
  await first.arrive("a");
  return { ...first, local, open };
}

test("remembers what was read where, each text once", async () => {
  const { border } = await start();
  assert.deepEqual(await border.sources(), []);
  await border.noteRead(A, ["Blue kettle", "Order 58213"], false);
  await border.noteRead(B, ["A map"], false);
  await border.noteRead(A, ["Order 58213", "Red kettle"], false);
  assert.deepEqual(await border.sources(), [{ site: B, text: "A map" }, { site: A, text: "Blue kettle\nOrder 58213\nRed kettle" }]);
});

test("a private site stays private, and its text isn't kept", async () => {
  const { border, session } = await start();
  await border.noteRead(A, ["Balance 9999x"], false);
  await border.noteRead(A, ["Hello"], true);
  await border.noteRead(A, ["Nothing special"], false);
  await border.markPrivate(B); // logged in there, before anything was read
  assert.deepEqual(await border.sources(), [{ site: A, text: null }, { site: B, text: null }]);
  assert.doesNotMatch(session.text(), /9999x|Hello|special/);
});

test("nothing is remembered about a page without words", async () => {
  const { border } = await start();
  await border.noteRead(A, ["", "/", " "], false);
  assert.deepEqual(await border.sources(), []);
});

test("a lock clears the text, and what was public counts as private from then on", async () => {
  const { border, vault, session } = await start();
  await border.noteRead(A, ["Order 58213"], false);
  await vault.lock();
  assert.doesNotMatch(session.text(), /58213/);
  assert.deepEqual(await border.sources(), [{ site: A, text: null }]);
  await border.noteRead(A, ["Something new"], false); // which doesn't bring back what was forgotten
  await border.noteRead(B, ["A map"], false);
  assert.deepEqual(await border.sources(), [{ site: A, text: null }, { site: B, text: "A map" }]);
});

test("after a browser restart, anything may be from a site that is no longer known", async () => {
  const { border, open, local } = await start();
  await border.noteRead(A, ["Order 58213"], false);
  assert.doesNotMatch(local.text(), /shop|58213/); // on disk is only that something was read
  const after = open();
  await after.arrive("a");
  assert.deepEqual(await after.border.sources(), [{ site: UNKNOWN, text: null }]);
  await after.border.noteRead(B, ["A map"], false);
  assert.deepEqual(await after.border.sources(), [{ site: UNKNOWN, text: null }, { site: B, text: "A map" }]);

  await after.arrive("b"); // a new agent session has read nothing
  assert.deepEqual(await after.border.sources(), []);
});

test("if nothing had been read before the restart, nothing is asked after it", async () => {
  const { open } = await start();
  const after = open();
  await after.arrive("a");
  assert.deepEqual(await after.border.sources(), []);
});

test("a login counts as reading, also after a browser restart", async () => {
  const { border, open } = await start();
  await border.markPrivate(A);
  const after = open();
  await after.arrive("a");
  assert.deepEqual(await after.border.sources(), [{ site: UNKNOWN, text: null }]);
});

test("with too much text, the site read longest ago counts as private, and none is forgotten", async () => {
  const { border } = await start();
  const third = Math.floor(MAX_TEXT / 3);
  await border.noteRead(A, ["a".repeat(third)], false);
  await border.noteRead(B, ["b".repeat(third)], false);
  await border.noteRead("https://c.example", ["c".repeat(third)], false);
  assert.ok((await border.sources()).every(({ text }) => text !== null));
  await border.noteRead(A, ["again"], false);
  await border.noteRead("https://d.example", ["d".repeat(1000)], false);
  const left = new Map((await border.sources()).map(({ site, text }) => [site, text?.length ?? null]));
  assert.deepEqual([...left], [[B, null], ["https://c.example", third], [A, third + 6], ["https://d.example", 1000]]);

  await border.noteRead(B, ["x".repeat(MAX_TEXT + 1)], false);
  await border.noteRead("https://e.example", ["x".repeat(MAX_TEXT + 1)], false); // too much on its own
  assert.ok((await border.sources()).every(({ site, text }) => text === null || site !== "https://e.example"));
  assert.equal((await border.sources()).length, 5);
});

test("remembers what the agent wrote, and says so if it no longer knows", async () => {
  const { border, vault, session, open } = await start();
  assert.deepEqual(await border.written(), []);
  await border.noteWritten(["order 58213", " "]);
  await border.noteWritten(["order 58213", "late"]);
  assert.deepEqual(await border.written(), ["order 58213", "late"]);

  await vault.lock();
  assert.doesNotMatch(session.text(), /58213/);
  await border.noteWritten(["more"]);
  assert.equal(await border.written(), null); // what came before is gone, so the rest says too little

  const after = open(); // a browser restart
  await after.arrive("a");
  assert.equal(await after.border.written(), null);
  await after.arrive("b");
  assert.deepEqual(await after.border.written(), []);
  await after.border.noteWritten(["x".repeat(MAX_WRITTEN + 1)]); // too much to keep
  assert.equal(await after.border.written(), null);
});
