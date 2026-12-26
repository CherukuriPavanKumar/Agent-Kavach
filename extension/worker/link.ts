// The extension's side of the connection to the server.
// Pairs once with a code, then connects by itself whenever the server is running.
import { KEEPALIVE_MS, PAIR_CODE_MS } from "../../shared/config.ts";
import { checkProof, keyFromCode, newCode, newNonce, prove } from "../../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage, type ToolRequest, type ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import { localStore, sessionStore } from "./store.ts";

export type LinkStatus = "not_paired" | "pairing" | "waiting" | "connected";

const PAIR_RETRY_MS = 2000;
const HANDSHAKE_WAIT_MS = 10_000;
const KEY = "pairingKey"; // in localStore
const LAST_SESSION = "lastSession"; // in sessionStore

export function startLink(
  onRequest: (request: ToolRequest, signal: AbortSignal) => Promise<ToolResult>,
  onNewSession: () => Promise<void>,
) {
  let key: string | null = null;
  let pairing: { code: string; ends: number } | null = null;
  let socket: WebSocket | null = null; // the one in use, whether still connecting or connected
  let connected = false; // both sides have proved they have the key

  const loaded = localStore.get(KEY).then((saved) => {
    key = (saved as string | undefined) ?? null;
  });

  /** Connects if there is something to prove and no connection yet. Safe to call at any time. */
  async function connect(): Promise<void> {
    await loaded;
    if (socket || (!key && !pairing)) return;
    const current = new WebSocket(`ws://127.0.0.1:${KAVACH_PORT}`);
    socket = current;
    talk(current)
      .catch(() => {}) // whatever went wrong, the connection is closed and tried again later
      .finally(() => {
        current.close();
        if (socket !== current) return; // a newer connection has taken over
        socket = null;
        connected = false;
      });
  }

  /** One connection from start to finish: hello, proof, welcome, then requests until it closes. */
  async function talk(current: WebSocket): Promise<void> {
    const read = messageReader(current);
    const tooSlow = setTimeout(() => current.close(), HANDSHAKE_WAIT_MS);

    const hello = await read();
    if (hello?.t !== "hello") return;
    const nonce = newNonce();
    const code = pairing?.code;
    const linkKey = code ? await keyFromCode(code, hello.nonce, nonce) : key;
    if (!linkKey) return;
    send(current, { t: "proof", nonce, proof: await prove(linkKey, "extension", hello.nonce, nonce) });

    const welcome = await read();
    if (welcome?.t !== "welcome") return;
    if (!(await checkProof(welcome.proof, linkKey, "server", hello.nonce, nonce))) return;
    clearTimeout(tooSlow);

    if (code) {
      // This was the pair command. The agent's own server connects separately, with the saved key.
      if (pairing?.code !== code) return; // the code ran out or was replaced meanwhile
      await localStore.set(KEY, linkKey);
      key = linkKey;
      pairing = null;
      return;
    }

    if (welcome.sessionId !== (await sessionStore.get(LAST_SESSION))) {
      await onNewSession();
      await sessionStore.set(LAST_SESSION, welcome.sessionId);
    }
    if (socket !== current) return;
    connected = true;
    await serve(current, read);
  }

  /** Runs the agent's requests until the connection closes. */
  async function serve(current: WebSocket, read: () => Promise<LinkMessage | null>): Promise<void> {
    const running = new Map<string, AbortController>(); // by requestId
    const run = async (requestId: string, request: ToolRequest) => {
      const controller = new AbortController();
      running.set(requestId, controller);
      const result = await onRequest(request, controller.signal).catch(() => refuse("internal"));
      running.delete(requestId);
      send(current, { t: "result", requestId, result });
    };

    // Chrome stops a worker after 30 quiet seconds. Messages on a WebSocket keep it running.
    const keepalive = setInterval(() => send(current, { t: "keepalive" }), KEEPALIVE_MS);
    while (true) {
      const message = await read();
      if (message?.t === "request") void run(message.requestId, message.request);
      else if (message?.t === "cancel") running.get(message.requestId)?.abort();
      else break; // closed, or not something the server should send
    }
    clearInterval(keepalive);
    for (const controller of running.values()) controller.abort(); // nobody is waiting for these now
  }

  /** Shows a new code and keeps trying to reach the pair command until it works or the code runs out. */
  async function pair(): Promise<string> {
    const code = newCode();
    pairing = { code, ends: Date.now() + PAIR_CODE_MS };
    socket?.close();
    socket = null;
    connected = false;
    keepTryingToPair(code);
    return code;
  }

  function keepTryingToPair(code: string): void {
    if (pairing?.code !== code) return; // done, or replaced by a newer code
    if (Date.now() >= pairing.ends) {
      pairing = null;
      return;
    }
    void connect();
    setTimeout(() => keepTryingToPair(code), PAIR_RETRY_MS);
  }

  function status(): LinkStatus {
    if (pairing) return "pairing";
    if (!key) return "not_paired";
    return connected ? "connected" : "waiting";
  }

  void connect();
  return { connect, pair, status };
}

/** Gives a function that waits for the next message. It gives null once closed, or for a bad message. */
function messageReader(socket: WebSocket): () => Promise<LinkMessage | null> {
  const stream = new ReadableStream<string>({
    start(queue) {
      socket.onmessage = (event) => queue.enqueue(String(event.data));
      socket.onclose = () => queue.close();
    },
  });
  const reader = stream.getReader();
  return async () => {
    const { value } = await reader.read();
    return value === undefined ? null : parseLinkMessage(value);
  };
}

function send(socket: WebSocket, message: LinkMessage): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
