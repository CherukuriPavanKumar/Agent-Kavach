// The extension's side of the connection to the server.
// Pairs once, when the user has compared a number, then connects by itself whenever the server is running.
import { KEEPALIVE_MS, PAIR_ASK_MS } from "../../shared/config.ts";
import { checkProof, newNonce, prove } from "../../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage, type ToolRequest, type ToolResult } from "../../shared/messages.ts";
import { agree, fingerprint, newHalf } from "../../shared/pairing.ts";
import { refuse } from "../../shared/refusals.ts";
import { localStore } from "./store.ts";

/** "looking" is after "Pair again", and "comparing" while the user compares the number. */
export type LinkStatus = "not_paired" | "looking" | "comparing" | "waiting" | "connected";

const LOOK_EVERY_MS = 2000;
const AFTER_PAIRING_MS = 30_000; // the setup command checks the connection now, so connect without waiting for the alarm
const HANDSHAKE_WAIT_MS = 10_000;
const KEY = "pairingKey"; // in localStore

export function startLink(
  onRequest: (request: ToolRequest, signal: AbortSignal) => Promise<ToolResult>,
  onAgentSession: (id: string) => Promise<unknown>, // when a server has proved itself, before its first request
) {
  let key: string | null = null;
  let lookUntil = 0; // look for the setup command until then, although Kavach is paired
  let pairedAt = 0;
  let lookedAt = 0;
  let declined = false; // the user said no, so don't ask again by ourselves
  let comparing: { number: string; answer: (yes: boolean) => void } | null = null;
  let socket: WebSocket | null = null; // the one in use, whether still connecting or connected
  let connected = false; // both sides have proved they have the key

  const loaded = localStore.get(KEY).then((saved) => {
    key = (saved as string | undefined) ?? null;
  });

  /** Connects if Kavach is paired and there is no connection yet. Safe to call at any time. */
  async function connect(): Promise<void> {
    await loaded;
    if (key) open();
  }

  const isLooking = () => (key ? Date.now() < lookUntil : !declined);

  /** The panel is open. If Kavach isn't paired, or the user wants to pair again, this finds the setup command. */
  async function look(): Promise<void> {
    await loaded;
    const isWanted = isLooking() || Date.now() < pairedAt + AFTER_PAIRING_MS;
    if (!isWanted || Date.now() - lookedAt < LOOK_EVERY_MS) return;
    lookedAt = Date.now();
    open();
  }

  function open(): void {
    if (socket) return;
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
    if (hello?.t === "pair_offer") {
      clearTimeout(tooSlow);
      return pairWith(current, read, hello.fingerprint);
    }
    if (hello?.t !== "hello" || !key) return;
    const nonce = newNonce();
    const usedKey = key;
    send(current, { t: "proof", nonce, proof: await prove(usedKey, "extension", hello.nonce, nonce) });

    const welcome = await read();
    if (welcome?.t !== "welcome") return;
    if (!(await checkProof(welcome.proof, usedKey, "server", hello.nonce, nonce))) return;
    clearTimeout(tooSlow);

    await onAgentSession(welcome.sessionId);
    if (socket !== current) return;
    connected = true;
    await serve(current, read);
  }

  /** The setup command wants to pair. Nothing is saved unless the user presses "Connect". See shared/pairing.ts. */
  async function pairWith(current: WebSocket, read: () => Promise<LinkMessage | null>, promised: string): Promise<void> {
    if (!isLooking()) return; // paired, and the user didn't ask to pair again
    const tooSlow = setTimeout(() => current.close(), PAIR_ASK_MS);
    try {
      const mine = await newHalf();
      send(current, { t: "pair_answer", half: mine.half });
      const reveal = await read();
      if (reveal?.t !== "pair_reveal" || (await fingerprint(reveal.half)) !== promised) return;
      const halves = { server: reveal.half, extension: mine.half };
      const agreed = await agree(mine, halves);

      const next = read(); // the server must stay silent until the user has answered
      const pressed = new Promise<boolean>((answer) => (comparing = { number: agreed.number, answer }));
      if (!(await Promise.race([pressed, next.then(() => false)]))) return;
      comparing = null;
      send(current, { t: "pair_accept", proof: await prove(agreed.key, "extension", halves.server, halves.extension) });

      const done = await next;
      if (done?.t !== "pair_done" || !(await checkProof(done.proof, agreed.key, "server", halves.server, halves.extension))) return;
      await localStore.set(KEY, agreed.key);
      key = agreed.key;
      lookUntil = 0;
      pairedAt = Date.now();
    } finally {
      clearTimeout(tooSlow);
      comparing = null;
    }
  }

  /** The user's answer to the number on show. A press meant for an older number does nothing. */
  function answerPairing(number: string, yes: boolean): void {
    if (comparing?.number !== number) return;
    if (!yes) {
      declined = true;
      lookUntil = 0;
    }
    comparing.answer(yes);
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

  /** The user wants to pair, also if Kavach is paired already. That pairing stays until there is a new one. */
  function pairAgain(): void {
    declined = false;
    lookUntil = Date.now() + PAIR_ASK_MS;
    lookedAt = 0;
    socket?.close();
    socket = null;
    connected = false;
  }

  function status(): LinkStatus {
    if (comparing) return "comparing";
    if (!key) return "not_paired";
    if (connected) return "connected";
    return Date.now() < lookUntil ? "looking" : "waiting";
  }

  void connect();
  return { connect, look, pairAgain, answerPairing, status, pairingNumber: () => comparing?.number };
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
