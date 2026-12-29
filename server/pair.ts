// The server's side of pairing. After "Connect" in Kavach's panel, it shows a number, and the user types it there.
// See shared/pairing.ts.
import { once } from "node:events";
import type { WebSocket } from "ws";
import { PAIR_NUMBER_MS } from "../shared/config.ts";
import { checkProof, prove } from "../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage } from "../shared/messages.ts";
import { agree, fingerprint, newHalf, newSecret, numberFor, seal } from "../shared/pairing.ts";
import { writeKey } from "./key-file.ts";
import { openServer, send, serverPort } from "./listen.ts";

const LAST_WAIT_MS = 5000;

/** A Kavach that doesn't want to pair hangs up at once. One that stays longer than this is asking the user. */
const ARRIVED_MS = 300;

/** Each number is at most two chances in a million for a program that doesn't know it. Without a limit, it could ask until one fits. */
const MOST_NUMBERS = 5;

/**
 * What has happened. Before there is a number:
 *   "arrived": Kavach's panel is open, and asks the user to connect
 *   "not_agreed": a Kavach hung up at once. It is paired already, and nobody pressed "Pair again"
 *   "went_away": it hung up later, because the user said no or closed it
 * And why a number doesn't work any more: "wrong_number", "too_late", or "number_ended" if the other side hung up.
 */
export type PairNote = "arrived" | "not_agreed" | "went_away" | "wrong_number" | "too_late" | "number_ended";
export type PairResult = "paired" | "busy" | "stopped" | "too_many";

type Options = {
  port?: number;
  numberMs?: number; // how long a number works
  signal: AbortSignal; // stops waiting
  onNumber: (number: string) => void; // a new number to show
  onNote: (note: PairNote) => void;
};

/** Waits for the extension, for as long as it takes. The key is saved only after the extension proves that the user typed the number. */
export async function pair({ port = serverPort(), numberMs = PAIR_NUMBER_MS, signal, onNumber, onNote }: Options): Promise<PairResult> {
  const server = await openServer(port);
  if (!server) return "busy";
  let numbers = 0;
  let isShowing = false; // one number at a time

  let isOver = false;
  const said = new Set<PairNote>();
  /** For what can happen again and again without the user. */
  const noteOnce = (note: PairNote) => {
    if (!said.has(note)) onNote(note);
    said.add(note);
  };

  /** One browser, or a program that says it is one. */
  async function meet(socket: WebSocket): Promise<"paired" | "too_many" | null> {
    const next = messagesOf(socket, signal);
    const mine = await newHalf();
    const secret = newSecret();
    send(socket, { t: "pair_offer", fingerprint: await fingerprint(mine.half), sealed: await seal("server", secret, mine.half) });

    let hasArrived = false;
    const timer = setTimeout(arrive, ARRIVED_MS);
    const answer = await next(); // comes when the user presses "Connect"
    clearTimeout(timer);
    if (answer) arrive();
    else if (!signal.aborted && !isOver) noteOnce(hasArrived ? "went_away" : "not_agreed");
    if (answer?.t !== "pair_answer") return null;
    const halves = { server: mine.half, extension: answer.half };
    const agreed = await agree(mine, halves).catch(() => null);
    if (!agreed || isShowing || numbers === MOST_NUMBERS) return null;

    isShowing = true;
    numbers++;
    send(socket, { t: "pair_reveal", half: mine.half });
    onNumber(numberFor(agreed.share, secret.digits));
    const problem = await whyNotTyped();
    if (problem) {
      isShowing = false;
      if (!signal.aborted) onNote(problem);
      return numbers === MOST_NUMBERS ? "too_many" : null;
    }
    await writeKey(agreed.key);
    send(socket, { t: "pair_done", proof: await prove(agreed.key, "server", halves.server, halves.extension) });
    await next(LAST_WAIT_MS); // the extension hangs up when it has saved the key too
    return "paired";

    function arrive(): void {
      hasArrived = true;
      noteOnce("arrived");
    }

    /** Null if the other side knows the number. It must seal its answer before we open ours, so it can't copy it. */
    async function whyNotTyped(): Promise<PairNote | null> {
      const started = Date.now();
      const typed = await next(numberMs);
      // The browser has the same clock, and may hang up a moment before ours is done.
      if (!typed) return Date.now() - started > numberMs * 0.95 ? "too_late" : "number_ended";
      if (typed.t !== "pair_typed") return "wrong_number";
      send(socket, { t: "pair_open", ...secret });
      const accept = await next(LAST_WAIT_MS);
      if (accept?.t !== "pair_accept") return "wrong_number"; // the browser saw that it doesn't fit, and hung up
      const expected = await seal("extension", { digits: secret.digits, nonce: accept.nonce }, halves.server, halves.extension);
      const isRight = typed.sealed === expected && (await checkProof(accept.proof, agreed!.key, "extension", halves.server, halves.extension));
      return isRight ? null : "wrong_number";
    }
  }

  try {
    return await new Promise<PairResult>((resolve, reject) => {
      signal.addEventListener("abort", () => resolve("stopped"));
      if (signal.aborted) resolve("stopped");
      server.on("connection", (socket) => {
        socket.on("error", () => {}); // a broken connection also closes, and closing is what we act on
        meet(socket)
          .then((result) => result && resolve(result), reject)
          .finally(() => socket.close());
      });
    });
  } finally {
    isOver = true;
    for (const socket of server.clients) socket.terminate();
    await new Promise((done) => server.close(done));
  }
}

/** Gives a function that waits for the next message. It gives null if the other side hangs up, is too slow, or can't be understood. */
function messagesOf(socket: WebSocket, stop: AbortSignal): (waitMs?: number) => Promise<LinkMessage | null> {
  const arrived: string[] = [];
  const closed = new AbortController();
  socket.on("message", (data) => arrived.push(data.toString()));
  socket.on("close", () => closed.abort());
  if (socket.readyState !== socket.OPEN) closed.abort();
  return async (waitMs) => {
    const signal = AbortSignal.any([stop, closed.signal, ...(waitMs ? [AbortSignal.timeout(waitMs)] : [])]);
    if (arrived.length === 0) await once(socket, "message", { signal }).catch(() => {});
    const text = arrived.shift();
    return text === undefined ? null : parseLinkMessage(text);
  };
}
