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
import { agree, fingerprint, newHalf } from "../shared/pairing.ts";
import { checkConnection } from "./check.ts";
import { readKey, writeKey } from "./key-file.ts";
import { openServer } from "./listen.ts";
import { pair } from "./pair.ts";

const home = await mkdtemp(path.join(tmpdir(), "kavach-pair-"));
process.env.KAVACH_HOME = home;
after(() => rm(home, { recursive: true, force: true }));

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

/** Does the extension's part, up to the moment when the user looks at the number. */
async function meet(t: TestContext, port: number) {
  const client = await connect(t, port);
  const offer = await client.next("pair_offer");
  const mine = await newHalf();
  client.say({ t: "pair_answer", half: mine.half });
  const { half } = await client.next("pair_reveal");
  assert.equal(await fingerprint(half), offer.fingerprint);
  return { ...client, halves: { server: half, extension: mine.half }, ...(await agree(mine, { server: half, extension: mine.half })) };
}

async function start(t: TestContext) {
  const port = await freePort();
  const stop = new AbortController();
  t.after(() => stop.abort());
  const numbers: string[] = [];
  const notes: string[] = [];
  const result = pair({ port, signal: stop.signal, onNumber: (number) => numbers.push(number), onNote: (note) => notes.push(note) });
  return { port, stop, numbers, notes, result };
}

test("both show the same number, and the key is saved only after Connect", async (t) => {
  await rm(home, { recursive: true, force: true });
  const { port, numbers, result } = await start(t);
  const client = await meet(t, port);
  while (numbers.length === 0) await sleep(5);
  assert.deepEqual(numbers, [client.number]);
  assert.equal(await readKey(), null);

  client.say({ t: "pair_accept", proof: await prove(client.key, "extension", client.halves.server, client.halves.extension) });
  const done = await client.next("pair_done");
  assert.ok(await checkProof(done.proof, client.key, "server", client.halves.server, client.halves.extension));
  client.socket.close();
  assert.equal(await result, "paired");
  assert.equal(await readKey(), client.key);
});

test("after a No it goes on waiting, with a new number, and keeps the old key", async (t) => {
  await writeKey("old");
  const { port, numbers, notes, result, stop } = await start(t);
  (await meet(t, port)).socket.close();
  const second = await meet(t, port);
  while (numbers.length < 2) await sleep(5);
  assert.equal(numbers[1], second.number);
  assert.notEqual(numbers[0], numbers[1]);
  assert.deepEqual(notes, ["number_refused"]);
  stop.abort();
  assert.equal(await result, "stopped");
  assert.equal(await readKey(), "old");
});

test("a wrong proof saves nothing", async (t) => {
  await writeKey("old");
  const { port } = await start(t);
  const client = await meet(t, port);
  client.say({ t: "pair_accept", proof: newNonce() });
  await once(client.socket, "close", { signal: AbortSignal.timeout(2000) });
  assert.equal(await readKey(), "old");
});

test("an extension that hangs up at once is paired already, and that is said once", async (t) => {
  const { port, notes, numbers } = await start(t);
  for (let i = 0; i < 2; i++) {
    const client = await connect(t, port);
    await client.next("pair_offer");
    client.socket.close();
    await once(client.socket, "close");
  }
  await meet(t, port);
  while (numbers.length === 0) await sleep(5);
  assert.deepEqual(notes, ["already_paired"]);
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
