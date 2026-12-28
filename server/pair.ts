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

/** Each number is at most two chances in a million for a program that doesn't know it. Without a limit, it could ask until one fits. */
const MOST_NUMBERS = 5;

/** "not_agreed": the browser hung up before there was a number. "number_ended": one was wrong, too old or refused. */
export type PairNote = "not_agreed" | "number_ended";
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
  let saidNotAgreed = false;

  /** One browser, or a program that says it is one. */
  async function meet(socket: WebSocket): Promise<"paired" | "too_many" | null> {
    const next = messagesOf(socket, signal);
    const mine = await newHalf();
    const secret = newSecret();
    send(socket, { t: "pair_offer", fingerprint: await fingerprint(mine.half), sealed: await seal("server", secret, mine.half) });

    const answer = await next(); // comes when the user presses "Connect"
    if (!answer && !signal.aborted && !saidNotAgreed) {
      saidNotAgreed = true;
      onNote("not_agreed");
    }
    if (answer?.t !== "pair_answer") return null;
    const halves = { server: mine.half, extension: answer.half };
    const agreed = await agree(mine, halves).catch(() => null);
    if (!agreed || isShowing || numbers === MOST_NUMBERS) return null;

    isShowing = true;
    numbers++;
    send(socket, { t: "pair_reveal", half: mine.half });
    onNumber(numberFor(agreed.share, secret.digits));
    if (!(await wasTyped())) {
      isShowing = false;
      if (!signal.aborted) onNote("number_ended");
      return numbers === MOST_NUMBERS ? "too_many" : null;
    }
    await writeKey(agreed.key);
    send(socket, { t: "pair_done", proof: await prove(agreed.key, "server", halves.server, halves.extension) });
    await next(LAST_WAIT_MS); // the extension hangs up when it has saved the key too
    return "paired";

    /** Whether the other side knows the number. It must seal its answer before we open ours, so it can't copy it. */
    async function wasTyped(): Promise<boolean> {
      const typed = await next(numberMs);
      if (typed?.t !== "pair_typed") return false;
      send(socket, { t: "pair_open", ...secret });
      const accept = await next(LAST_WAIT_MS);
      if (accept?.t !== "pair_accept") return false;
      const expected = await seal("extension", { digits: secret.digits, nonce: accept.nonce }, halves.server, halves.extension);
      return typed.sealed === expected && (await checkProof(accept.proof, agreed!.key, "extension", halves.server, halves.extension));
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
