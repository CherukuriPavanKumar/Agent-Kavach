// The extension's side of the connection to the server.
// Pairs once, when the user has typed the number from the terminal, then connects by itself whenever the server is running.
import { KEEPALIVE_MS, PAIR_LOOK_MS } from "../../shared/config.ts";
import { checkProof, newNonce, prove } from "../../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage, type ToolRequest, type ToolResult } from "../../shared/messages.ts";
import { agree, fingerprint, newHalf, seal, secretIn } from "../../shared/pairing.ts";
import { refuse } from "../../shared/refusals.ts";
import { localStore } from "./store.ts";

/** "looking" is after "Pair again", and "pairing" while Kavach waits for the user's answer. */
export type LinkStatus = "not_paired" | "looking" | "pairing" | "waiting" | "connected";

/** First the user agrees to connect, then types the number. "failed" says why the last try didn't work. */
export type PairingStep = { id: string; step: "connect" | "type"; failed?: "wrong_number" | "too_late" | "ended" };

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
  let asking: (PairingStep & { answer: (typed: string | null) => void }) | null = null;
  let failed: PairingStep["failed"];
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
      return pairWith(current, read, hello);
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

  /** The setup command wants to pair. Nothing is saved unless the user types its number. See shared/pairing.ts. */
  async function pairWith(current: WebSocket, read: () => Promise<LinkMessage | null>, offer: Extract<LinkMessage, { t: "pair_offer" }>): Promise<void> {
    if (!isLooking()) return; // paired, and the user didn't ask to pair again
    let tooSlow: ReturnType<typeof setTimeout> | undefined;
    try {
      const reveal = read(); // the server must stay silent until we send our half
      if ((await askUser("connect", reveal)) === null) return;

      tooSlow = setTimeout(() => {
        failed = "too_late";
        current.close();
      }, KAVACH_PAIR_NUMBER_MS);
      failed = "ended"; // unless it goes well
      if (key) lookUntil = Date.now() + PAIR_LOOK_MS; // so that the user can try again
      const mine = await newHalf();
      send(current, { t: "pair_answer", half: mine.half });
      const revealed = await reveal;
      if (revealed?.t !== "pair_reveal" || (await fingerprint(revealed.half)) !== offer.fingerprint) return;
      const halves = { server: revealed.half, extension: mine.half };
      const agreed = await agree(mine, halves);

      const opening = read(); // silent again, until the user has typed the number
      if (socket !== current) return; // "Pair again" was pressed meanwhile
      const typed = await askUser("type", opening);
      if (typed === null) return;
      const digits = secretIn(typed, agreed.share);
      const nonce = newNonce();
      if (digits !== null) send(current, { t: "pair_typed", sealed: await seal("extension", { digits, nonce }, halves.server, halves.extension) });
      const opened = digits === null ? null : await opening;
      const isPromised = opened?.t === "pair_open" && (await seal("server", opened, halves.server)) === offer.sealed;
      if (!isPromised || opened.digits !== digits) {
        failed = "wrong_number"; // and hang up without opening ours, so that this number is used up
        return;
      }
      send(current, { t: "pair_accept", nonce, proof: await prove(agreed.key, "extension", halves.server, halves.extension) });

      const saved = await read();
      if (saved?.t !== "pair_done" || !(await checkProof(saved.proof, agreed.key, "server", halves.server, halves.extension))) return;
      await localStore.set(KEY, agreed.key);
      key = agreed.key;
      failed = undefined;
      lookUntil = 0;
      pairedAt = Date.now();
    } finally {
      clearTimeout(tooSlow);
      if (socket === current) asking = null; // a newer connection may be asking already
    }
  }

  /** Shows a step in the panel. Gives what the user typed, or null after a No, or if the server speaks or hangs up first. */
  function askUser(step: PairingStep["step"], server: Promise<unknown>): Promise<string | null> {
    const pressed = new Promise<string | null>((answer) => (asking = { id: newNonce(), step, failed, answer }));
    return Promise.race([pressed, server.then(() => null)]);
  }

  /** The user's answer to the step on show. A press meant for an older one does nothing. */
  function answerPairing(id: string, yes: boolean, typed = ""): void {
    if (asking?.id !== id) return;
    if (!yes) {
      declined = true;
      lookUntil = 0;
    }
    asking.answer(yes ? typed : null);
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
    lookUntil = Date.now() + PAIR_LOOK_MS;
    failed = undefined;
    lookedAt = 0;
    socket?.close();
    socket = null;
    asking = null;
    connected = false;
  }

  function status(): LinkStatus {
    if (asking) return "pairing";
    if (!key) return "not_paired";
    if (connected) return "connected";
    return Date.now() < lookUntil ? "looking" : "waiting";
  }

  /** For the panel. The number isn't in it: the user has to read it in the terminal. */
  function pairing(): PairingStep | undefined {
    return asking ? { id: asking.id, step: asking.step, failed: asking.failed } : undefined;
  }

  void connect();
  return { connect, look, pairAgain, answerPairing, status, pairing, isDeclined: () => declined };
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
