import { after, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";
import { EXTENSION_ID } from "../shared/config.ts";
import { checkProof, newNonce, prove } from "../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage } from "../shared/messages.ts";
import { agree, fingerprint, newHalf, seal, secretIn } from "../shared/pairing.ts";
import { checkConnection } from "./check.ts";
import { readKey, writeKey } from "./key-file.ts";
import { openServer } from "./listen.ts";
import { pair } from "./pair.ts";

const home = await mkdtemp(path.join(tmpdir(), "kavach-pair-"));
process.env.KAVACH_HOME = home;
after(() => rm(home, { recursive: true, force: true }));

async function until(isTrue: () => boolean): Promise<void> {
  for (const end = Date.now() + 3000; !isTrue(); await sleep(5)) assert.ok(Date.now() < end, "It didn't happen in time");
}

/** A free port, for one test. */
async function freePort(): Promise<number> {
  const server = (await openServer(0))!;
  const { port } = server.address() as { port: number };
  await new Promise((done) => server.close(done));
  return port;
}

/** A real WebSocket client that stands in for the extension. */
async function connect(t: TestContext, port: number) {
  for (const until = Date.now() + 3000; Date.now() < until; ) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: `chrome-extension://${EXTENSION_ID}` });
    const waiting: LinkMessage[] = [];
    socket.on("message", (data) => waiting.push(parseLinkMessage(data.toString())!));
    if (await once(socket, "open").then(() => true, () => false)) {
      t.after(() => socket.terminate());
      return {
        socket,
        say: (message: LinkMessage) => socket.send(JSON.stringify(message)),
        async next<T extends LinkMessage["t"]>(kind: T): Promise<Extract<LinkMessage, { t: T }>> {
          while (waiting.length === 0) await once(socket, "message", { signal: AbortSignal.timeout(2000) });
          const message = waiting.shift()!;
          assert.equal(message.t, kind);
          return message as Extract<LinkMessage, { t: T }>;
        },
      };
    }
    await sleep(20); // the server isn't listening yet
  }
  throw new Error("The server isn't listening");
}

/** Does the extension's part, up to the moment when the user types the number. */
async function meet(t: TestContext, port: number) {
  const client = await connect(t, port);
  const offer = await client.next("pair_offer");
  const mine = await newHalf();
  client.say({ t: "pair_answer", half: mine.half });
  const { half } = await client.next("pair_reveal");
  assert.equal(await fingerprint(half), offer.fingerprint);
  const halves = [half, mine.half] as const; // the server's first
  const { key, share } = await agree(mine, { server: half, extension: mine.half });
  /** The user types this number. Gives what the server then opens. */
  async function type(number: string, nonce = newNonce()) {
    const digits = secretIn(number, share)!;
    client.say({ t: "pair_typed", sealed: await seal("extension", { digits, nonce }, ...halves) });
    const opened = await client.next("pair_open");
    assert.equal(await seal("server", opened, half), offer.sealed);
    return { opened, digits, nonce };
  }
  const accept = async (nonce: string) => client.say({ t: "pair_accept", nonce, proof: await prove(key, "extension", ...halves) });
  return { ...client, key, share, halves, type, accept };
}

async function start(t: TestContext, numberMs?: number) {
  const port = await freePort();
  const stop = new AbortController();
  t.after(() => stop.abort());
  const numbers: string[] = [];
  const notes: string[] = [];
  const result = pair({ port, numberMs, signal: stop.signal, onNumber: (number) => numbers.push(number), onNote: (note) => notes.push(note) });
  return { port, stop, numbers, notes, result };
}

test("the key is saved when the extension proves that the number was typed", async (t) => {
  await rm(home, { recursive: true, force: true });
  const { port, numbers, result } = await start(t);
  const client = await meet(t, port);
  await until(() => numbers.length === 1);
  assert.match(numbers[0]!, /^\d{3} \d{3}$/);
  const { opened, digits, nonce } = await client.type(numbers[0]!);
  assert.equal(opened.digits, digits); // so the extension knows that the server showed this number
  assert.equal(await readKey(), null);

  await client.accept(nonce);
  const done = await client.next("pair_done");
  assert.ok(await checkProof(done.proof, client.key, "server", ...client.halves));
  client.socket.close();
  assert.equal(await result, "paired");
  assert.equal(await readKey(), client.key);
});

// Any program can say that it is the extension. It must not be able to pair while nobody types anything.
test("a program that doesn't know the number can't pair, not even once it has seen the server's secret", async (t) => {
  await writeKey("old");
  const { port, numbers, notes } = await start(t);
  const guessing = await meet(t, port);
  await until(() => numbers.length === 1);
  const wrong = numbers[0]!.startsWith("1") ? "200 000" : "100 000";
  const { nonce } = await guessing.type(wrong);
  await guessing.accept(nonce);
  await until(() => guessing.socket.readyState === guessing.socket.CLOSED);

  const silent = await meet(t, port); // it doesn't say that a number was typed
  await silent.accept(newNonce());
  await until(() => silent.socket.readyState === silent.socket.CLOSED);
  assert.deepEqual(notes, ["arrived", "wrong_number", "wrong_number"]); // "arrived" is only said once
  assert.equal(await readKey(), "old");
});

test("after a number that didn't work there is a new one, and the old key stays", async (t) => {
  await writeKey("old");
  const { port, numbers, notes, result, stop } = await start(t);
  (await meet(t, port)).socket.close();
  await until(() => notes.length === 2);
  await meet(t, port);
  await until(() => numbers.length === 2);
  assert.notEqual(numbers[0], numbers[1]);
  assert.deepEqual(notes, ["arrived", "number_ended"]);
  stop.abort();
  assert.equal(await result, "stopped");
  assert.equal(await readKey(), "old");
});

test("no number is shown until the extension answers, however long that takes", async (t) => {
  const { port, numbers, notes } = await start(t, 50);
  const client = await connect(t, port);
  await client.next("pair_offer");
  await sleep(500); // the user hasn't pressed "Connect" yet
  assert.equal(client.socket.readyState, client.socket.OPEN);
  assert.deepEqual([numbers, notes], [[], ["arrived"]]); // so that setup can go on to the next step
});

test("a number expires, and then even the right answer saves nothing", async (t) => {
  await writeKey("old");
  const { port, notes } = await start(t, 100);
  const client = await meet(t, port);
  await sleep(300);
  client.say({ t: "pair_typed", sealed: newNonce() });
  await until(() => client.socket.readyState === client.socket.CLOSED);
  assert.deepEqual(notes, ["arrived", "too_late"]);
  assert.equal(await readKey(), "old");
});

test("a browser that hangs up while Kavach waits for Connect is noticed", async (t) => {
  const { port, notes, numbers } = await start(t);
  const client = await connect(t, port);
  await client.next("pair_offer");
  await until(() => notes.length === 1);
  client.socket.close();
  await until(() => notes.length === 2);
  assert.deepEqual([notes, numbers], [["arrived", "went_away"], []]);
});

// Without a limit, a program could connect again and again until the terminal shows the number that it needs.
test("after five numbers pairing stops", async (t) => {
  const { port, numbers, notes, result } = await start(t);
  for (let i = 1; i <= 5; i++) {
    (await meet(t, port)).socket.close();
    await until(() => notes.filter((note) => note === "number_ended").length === i);
  }
  assert.equal(await result, "too_many");
  assert.equal(numbers.length, 5);
});

test("only one number is shown at a time", async (t) => {
  const { port, numbers } = await start(t);
  const second = await connect(t, port);
  await second.next("pair_offer");
  await meet(t, port); // the one that has waited longer doesn't stand in the way
  second.say({ t: "pair_answer", half: (await newHalf()).half });
  await until(() => second.socket.readyState === second.socket.CLOSED);
  assert.equal(numbers.length, 1);
});

test("a wrong proof saves nothing", async (t) => {
  await writeKey("old");
  const { port, numbers } = await start(t);
  const client = await meet(t, port);
  await until(() => numbers.length === 1);
  const { nonce } = await client.type(numbers[0]!);
  client.say({ t: "pair_accept", nonce, proof: newNonce() });
  await once(client.socket, "close", { signal: AbortSignal.timeout(2000) });
  assert.equal(await readKey(), "old");
});

test("an extension that hangs up without an answer costs no number, and that is said once", async (t) => {
  const { port, notes, numbers } = await start(t);
  for (let i = 0; i < 7; i++) {
    const client = await connect(t, port);
    await client.next("pair_offer");
    client.socket.close();
    await once(client.socket, "close");
  }
  await meet(t, port);
  await until(() => numbers.length === 1);
  assert.deepEqual(notes, ["not_agreed", "arrived"]);
});

test("a port that is taken", async (t) => {
  const taken = (await openServer(0))!;
  t.after(() => taken.close());
  const { port } = taken.address() as { port: number };
  assert.equal(await pair({ port, signal: AbortSignal.timeout(2000), onNumber() {}, onNote() {} }), "busy");
  assert.equal(await checkConnection({ port, waitMs: 100 }), "busy");
});

/** Connects and proves that it has this key, as a paired extension does. */
async function knock(t: TestContext, port: number, key: string) {
  const client = await connect(t, port);
  const { nonce: serverNonce } = await client.next("hello");
  const nonce = newNonce();
  client.say({ t: "proof", nonce, proof: await prove(key, "extension", serverNonce, nonce) });
  await once(client.socket, "close", { signal: AbortSignal.timeout(2000) }); // no welcome, so no agent session starts
}

test("the check: connected, wrong key, nobody there, no key", async (t) => {
  const key = newNonce();
  await writeKey(key);
  for (const [withKey, expected] of [[key, "connected"], [newNonce(), "wrong_key"]] as const) {
    const port = await freePort();
    const result = checkConnection({ port, waitMs: 1000 });
    await knock(t, port, withKey);
    assert.equal(await result, expected);
  }
  assert.equal(await checkConnection({ port: await freePort(), waitMs: 100 }), "nobody");
  await rm(home, { recursive: true });
  assert.equal(await checkConnection({ port: await freePort(), waitMs: 100 }), "no_key");
});

test("another browser without the key can't hide the one that has it", async (t) => {
  const key = newNonce();
  await writeKey(key);
  const port = await freePort();
  const result = checkConnection({ port, waitMs: 5000 });
  await knock(t, port, newNonce());
  await knock(t, port, key);
  assert.equal(await result, "connected");
});
