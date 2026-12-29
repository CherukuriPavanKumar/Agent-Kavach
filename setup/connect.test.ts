// What setup says while it waits for the browser. A small WebSocket client stands in for Kavach's extension.
// The real one is in tests/e2e/setup.spec.ts.
import { after, beforeEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";
import { writeKey } from "../server/key-file.ts";
import { openServer } from "../server/listen.ts";
import { EXTENSION_ID } from "../shared/config.ts";
import { newHalf } from "../shared/pairing.ts";
import type { Computer } from "./computer.ts";
import { connectBrowser, type Desktop } from "./connect.ts";
import { findPlaces } from "./places.ts";
import type { Terminal } from "./terminal.ts";

const home = await mkdtemp(path.join(tmpdir(), "kavach connect "));
process.env.KAVACH_HOME = path.join(home, "keys");
const places = findPlaces({ platform: process.platform, env: {}, home })!;
const chrome = { name: "Chrome" as const, version: 158, profile: "", program: "" };
const brave = { ...chrome, name: "Brave" as const };
const computer: Computer = { places, env: {}, node: "26.0.0", browsers: [chrome], claude: null, sandboxProblem: null, isWsl: false, pack: "" };
beforeEach(() => rm(path.join(home, "keys"), { recursive: true, force: true }));
after(() => rm(home, { recursive: true, force: true }));

async function start(t: TestContext, { browsers = [chrome], desktop = {}, helpMs, answer = 0 }: { browsers?: Computer["browsers"]; desktop?: Partial<Desktop>; helpMs?: number; answer?: number } = {}) {
  const server = (await openServer(0))!;
  const { port } = server.address() as { port: number };
  await new Promise((done) => server.close(done));
  process.env.KAVACH_PORT = String(port);
  const said: string[] = [];
  const asked: string[][] = [];
  const terminal: Terminal = {
    say: (text = "") => void said.push(text),
    heading: (text) => void said.push(text),
    choose: async (_question, options) => (asked.push(options), answer),
  };
  const stop = new AbortController();
  const done: Desktop = { copy: async () => true, openPage: async () => "tab", isRunning: async () => true, ...desktop };
  const result = connectBrowser(terminal, { ...computer, browsers }, { signal: stop.signal, isNew: false, desktop: done, helpMs, checkMs: 200 });
  t.after(() => (stop.abort(), result));
  const text = () => said.join("\n");
  return {
    port, asked, text,
    async until(wanted: string | RegExp) {
      for (const end = Date.now() + 5000; !(typeof wanted === "string" ? text().includes(wanted) : wanted.test(text())); await sleep(10)) {
        assert.ok(Date.now() < end, `It never said ${wanted}, only:\n${text()}`);
      }
    },
  };
}

/** The extension, up to its first message. */
async function arrive(t: TestContext, port: number) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: `chrome-extension://${EXTENSION_ID}` });
  t.after(() => socket.terminate());
  await once(socket, "message");
  return socket;
}

test("says one step at a time, and goes on by itself when Kavach's panel opens", async (t) => {
  const copied: string[] = [];
  const me = await start(t, { desktop: { copy: async (text) => (copied.push(text), true) } });
  await me.until("Waiting");
  const folder = path.join(places.kavach, "extension");
  assert.deepEqual(copied, [folder]);
  assert.match(me.text(), /Step 2 of 4: Add Kavach to your browser/);
  for (const part of ["empty tab", "chrome://extensions", "Developer mode", "Load unpacked", "copied", folder, "Open Kavach"]) assert.ok(me.text().includes(part), part);
  assert.ok(!me.text().includes("Step 3"));
  const socket = await arrive(t, me.port);
  await me.until("Step 3 of 4: Connect");
  assert.ok(!me.text().includes("Your number"));
  socket.send(JSON.stringify({ t: "pair_answer", half: (await newHalf()).half }));
  await me.until(/Your number is +\d{3} \d{3}/);
});

test("where nothing could be opened or copied, it says what to do instead", async (t) => {
  const me = await start(t, { desktop: { copy: async () => false, openPage: async () => "nothing" } });
  await me.until("Waiting");
  assert.ok(!/copied|empty tab|Ctrl\+V/.test(me.text()), me.text());
  for (const part of ["Open Chrome", "chrome://extensions", path.join(places.kavach, "extension")]) assert.ok(me.text().includes(part), part);
});

test("asks which browser only if there are two that are new enough", async (t) => {
  const two = await start(t, { browsers: [chrome, brave], answer: 1 });
  await two.until("Waiting");
  assert.deepEqual(two.asked, [["Chrome", "Brave"]]);
  assert.ok(two.text().includes("brave://extensions") && !two.text().includes("chrome://extensions"));
  const one = await start(t, { browsers: [{ ...chrome, version: 120 }, brave] });
  await one.until("Waiting");
  assert.deepEqual(one.asked, []);
  assert.ok(one.text().includes("brave://extensions"));
});

test("after a while it helps with the wrong folder, or a closed browser", async (t) => {
  const wrongFolder = await start(t, { helpMs: 100 });
  await wrongFolder.until("Manifest file is missing");
  assert.match(wrongFolder.text(), /another folder/);
  assert.match(wrongFolder.text(), /puzzle icon/);
  const closed = await start(t, { helpMs: 100, desktop: { isRunning: async () => false } });
  await closed.until("Chrome is closed");
  assert.ok(!closed.text().includes("Manifest"));
});

test("a browser that is closed before Connect is noticed", async (t) => {
  const me = await start(t, { desktop: { isRunning: async () => false } });
  await me.until("Waiting");
  await sleep(50); // it listens a moment later
  const socket = await arrive(t, me.port);
  await me.until("Step 3 of 4");
  socket.close();
  await me.until("Chrome is closed");
});

test("a program on Kavach's port is named, and setup goes on when it is gone", async (t) => {
  const taken = (await openServer(0))!;
  const { port } = taken.address() as { port: number };
  process.env.KAVACH_PORT = String(port);
  const said: string[] = [];
  const stop = new AbortController();
  const terminal: Terminal = { say: (text = "") => void said.push(text), heading: (text) => void said.push(text), choose: async () => 0 };
  const desktop: Desktop = { copy: async () => true, openPage: async () => "tab", isRunning: async () => true };
  const result = connectBrowser(terminal, computer, { signal: stop.signal, isNew: false, desktop, busyMs: 50 });
  for (const end = Date.now() + 3000; !said.join("\n").includes("Close Claude Code"); await sleep(10)) assert.ok(Date.now() < end, said.join("\n"));
  await new Promise((done) => taken.close(done));
  await sleep(200);
  await arrive(t, port);
  await sleep(500);
  assert.match(said.join("\n"), /Step 3 of 4/);
  assert.equal(said.join("\n").match(/Close Claude Code/g)!.length, 1);
  stop.abort();
  await result;
});

test("with a key from before and no answer, it says how to open Kavach, and later how to add it again", async (t) => {
  await writeKey("a-key-from-before");
  const me = await start(t, { helpMs: 300 });
  await me.until("didn't answer");
  assert.match(me.text(), /puzzle icon/);
  assert.ok(!me.text().includes("Developer mode"));
  await me.until("Developer mode");
});
