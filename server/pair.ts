// The server's side of pairing. It shows a number, and the user presses "Connect" in Kavach's panel
// if the panel shows the same one. See shared/pairing.ts.
import { once } from "node:events";
import type { WebSocket } from "ws";
import { checkProof, prove } from "../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage } from "../shared/messages.ts";
import { agree, fingerprint, newHalf } from "../shared/pairing.ts";
import { writeKey } from "./key-file.ts";
import { openServer, send, serverPort } from "./listen.ts";

const ANSWER_WAIT_MS = 5000;
const USER_WAIT_MS = 150_000; // longer than the panel shows its question

export type PairNote = "already_paired" | "number_refused";

type Options = {
  port?: number;
  signal: AbortSignal; // stops waiting
  onNumber: (number: string) => void; // a new number to show
  onNote: (note: PairNote) => void; // each one is said once
};

/** Waits for the extension, for as long as it takes. The key is saved only after the user has pressed "Connect". */
export async function pair({ port = serverPort(), signal, onNumber, onNote }: Options): Promise<"paired" | "busy" | "stopped"> {
  const server = await openServer(port);
  if (!server) return "busy";
  const said = new Set<PairNote>();
  const waiting: WebSocket[] = []; // two browsers may ask at the same time
  server.on("connection", (socket) => {
    socket.on("error", () => {}); // a broken connection also closes, and closing is what we act on
    waiting.push(socket);
  });
  try {
    while (!signal.aborted) {
      if (waiting.length === 0) await once(server, "connection", { signal }).catch(() => {});
      const socket = waiting.shift();
      if (!socket) continue;
      const result = await pairWith(socket, onNumber, signal);
      socket.close();
      if (result === "paired") return result;
      if (result && !signal.aborted && !said.has(result)) {
        said.add(result);
        onNote(result);
      }
    }
    return "stopped";
  } finally {
    for (const socket of server.clients) socket.terminate();
    await new Promise((done) => server.close(done));
  }
}

/** One try. Gives null if the other side said something wrong. */
async function pairWith(socket: WebSocket, onNumber: (number: string) => void, signal: AbortSignal): Promise<"paired" | PairNote | null> {
  const next = messagesOf(socket, signal);
  const mine = await newHalf();
  send(socket, { t: "pair_offer", fingerprint: await fingerprint(mine.half) });

  const answer = await next(ANSWER_WAIT_MS);
  if (!answer) return "already_paired"; // it hangs up on an offer that the user didn't ask for
  if (answer.t !== "pair_answer") return null;
  const halves = { server: mine.half, extension: answer.half };
  const agreed = await agree(mine, halves).catch(() => null);
  if (!agreed) return null;
  send(socket, { t: "pair_reveal", half: mine.half });
  onNumber(agreed.number);

  const accept = await next(USER_WAIT_MS);
  if (!accept) return "number_refused";
  if (accept.t !== "pair_accept") return null;
  if (!(await checkProof(accept.proof, agreed.key, "extension", halves.server, halves.extension))) return null;

  await writeKey(agreed.key);
  send(socket, { t: "pair_done", proof: await prove(agreed.key, "server", halves.server, halves.extension) });
  await next(ANSWER_WAIT_MS); // the extension hangs up when it has saved the key too
  return "paired";
}

/** Gives a function that waits for the next message. It gives null if there is none in time, or it can't be read. */
function messagesOf(socket: WebSocket, stop: AbortSignal): (waitMs: number) => Promise<LinkMessage | null> {
  const arrived: string[] = [];
  const closed = new AbortController();
  socket.on("message", (data) => arrived.push(data.toString()));
  socket.on("close", () => closed.abort());
  if (socket.readyState !== socket.OPEN) closed.abort();
  return async (waitMs) => {
    const signal = AbortSignal.any([stop, closed.signal, AbortSignal.timeout(waitMs)]);
    if (arrived.length === 0) await once(socket, "message", { signal }).catch(() => {});
    const text = arrived.shift();
    return text === undefined ? null : parseLinkMessage(text);
  };
}
