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
import { parseLinkMessage, type LinkMessage, type ToolRequest } from "../shared/messages.ts";
import { refuse } from "../shared/refusals.ts";
import { writeKey } from "./key-file.ts";
import { ExtensionLink } from "./link.ts";

const home = await mkdtemp(path.join(tmpdir(), "kavach-link-"));
process.env.KAVACH_HOME = home;
after(() => rm(home, { recursive: true }));

const key = newNonce(); // a key is 32 random bytes, the same as a nonce
await writeKey(key);

const read: ToolRequest = { tool: "read_page" };
const never = new AbortController().signal;

/** Starts a server on any free port, or on the given one. */
async function startLink(t: TestContext, port = 0) {
  const link = new ExtensionLink({ port });
  t.after(() => link.close());
  while (!link.address()) await sleep(5);
  return { link, port: link.address()!.port };
}

/** A real WebSocket client that stands in for the extension. */
function openClient(t: TestContext, port: number, origin = `chrome-extension://${EXTENSION_ID}`) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin });
  t.after(() => socket.terminate());
  const received: LinkMessage[] = [];
  socket.on("message", (data) => received.push(parseLinkMessage(data.toString())!));
  return {
    socket,
    received,
    say: (message: LinkMessage) => socket.send(JSON.stringify(message)),
    /** Waits for the next message of one kind, and takes it. */
    async next<T extends LinkMessage["t"]>(kind: T): Promise<Extract<LinkMessage, { t: T }>> {
      while (true) {
        const at = received.findIndex((message) => message.t === kind);
        if (at >= 0) return received.splice(at, 1)[0] as Extract<LinkMessage, { t: T }>;
        await once(socket, "message", { signal: AbortSignal.timeout(2000) });
      }
    },
  };
}

/** Connects and proves it has the key, as the extension does. */
async function connect(t: TestContext, port: number, withKey = key) {
  const client = openClient(t, port);
  const { nonce: serverNonce } = await client.next("hello");
  const nonce = newNonce();
  client.say({ t: "proof", nonce, proof: await prove(withKey, "extension", serverNonce, nonce) });
  return { ...client, serverNonce, nonce };
}

async function connectFully(t: TestContext, port: number) {
  const client = await connect(t, port);
  const welcome = await client.next("welcome");
  return { ...client, welcome };
}

test("a request goes to the extension and its result comes back", async (t) => {
  const { link, port } = await startLink(t);
  const client = await connectFully(t, port);
  assert.ok(await checkProof(client.welcome.proof, key, "server", client.serverNonce, client.nonce));

  const answer = link.send(read, never);
  const { requestId, request } = await client.next("request");
  assert.deepEqual(request, read);
  client.say({ t: "result", requestId, result: refuse("locked") });
  assert.deepEqual(await answer, refuse("locked"));
});

// An agent may send a "fill" and a "click" at once, and the click must not come first.
test("requests sent at the same time arrive in the order they were sent", async (t) => {
  const { link, port } = await startLink(t);
  const wanted = Array.from({ length: 300 }, (_, i) => i + 1);
  const early = wanted.slice(0, 100).map((id) => link.send({ tool: "click", id }, never)); // the extension isn't there yet
  const client = await connectFully(t, port);
  const late = wanted.slice(100).map((id) => link.send({ tool: "click", id }, never));
  const arrived: number[] = [];
  while (arrived.length < wanted.length) {
    const { request, requestId } = await client.next("request");
    arrived.push((request as { id: number }).id);
    client.say({ t: "result", requestId, result: refuse("locked") });
  }
  assert.deepEqual(arrived, wanted);
  await Promise.all([...early, ...late]);
});

test("refuses a wrong origin", async (t) => {
  const { port } = await startLink(t);
  const { socket } = openClient(t, port, "https://evil.example");
  const [error] = await once(socket, "error").catch((error) => [error]);
  assert.match(String(error), /403/);
});

test("refuses a wrong key", async (t) => {
  const { link, port } = await startLink(t);
  const answer = link.send(read, AbortSignal.timeout(300));
  const client = await connect(t, port, newNonce());
  await once(client.socket, "close");
  assert.deepEqual(await answer, refuse("cancelled")); // it was still waiting for the real extension
  assert.deepEqual(client.received, []);
});

test("refuses messages in the wrong order", async (t) => {
  const { port } = await startLink(t);
  const client = openClient(t, port);
  await client.next("hello");
  client.say({ t: "keepalive" });
  await once(client.socket, "close");
  assert.deepEqual(client.received, []);
});

test("listens only on 127.0.0.1", async (t) => {
  const { link } = await startLink(t);
  assert.equal(link.address()!.address, "127.0.0.1");
});

test("second session is told why", async (t) => {
  const first = await startLink(t);
  const second = new ExtensionLink({ port: first.port });
  t.after(() => second.close());
  assert.deepEqual(await second.send(read, never), refuse("busy"));

  await first.link.close();
  const answer = second.send(read, never); // tries the port again
  while (!second.address()) await sleep(5);
  const client = await connectFully(t, first.port);
  const { requestId } = await client.next("request");
  client.say({ t: "result", requestId, result: refuse("locked") });
  assert.deepEqual(await answer, refuse("locked"));
});

test("without a key, says so and leaves the port free for pairing", async (t) => {
  process.env.KAVACH_HOME = path.join(home, "not-paired");
  t.after(() => (process.env.KAVACH_HOME = home));
  const link = new ExtensionLink({ port: 0 });
  t.after(() => link.close());
  assert.deepEqual(await link.send(read, never), refuse("not_paired"));
  assert.equal(link.address(), null);
});

test("a lost connection is reported, not repeated", async (t) => {
  const { link, port } = await startLink(t);
  const client = await connectFully(t, port);
  const answer = link.send(read, never);
  await client.next("request");
  client.socket.terminate();
  assert.deepEqual(await answer, refuse("interrupted"));

  const again = await connectFully(t, port);
  await sleep(200);
  assert.deepEqual(again.received, []);
  assert.equal(again.welcome.sessionId, client.welcome.sessionId); // still the same agent session
});

test("a new connection replaces the old one", async (t) => {
  const { link, port } = await startLink(t);
  const old = await connectFully(t, port);
  const oldClosed = once(old.socket, "close");
  const current = await connectFully(t, port);
  await oldClosed;

  const answer = link.send(read, never);
  const { requestId } = await current.next("request");
  current.say({ t: "result", requestId, result: refuse("locked") });
  assert.deepEqual(await answer, refuse("locked"));
});

test("cancel is passed on", async (t) => {
  const { link, port } = await startLink(t);
  const client = await connectFully(t, port);
  const agent = new AbortController();
  const answer = link.send(read, agent.signal);
  const { requestId } = await client.next("request");
  agent.abort();
  assert.deepEqual(await answer, refuse("cancelled"));
  assert.equal((await client.next("cancel")).requestId, requestId);
});
