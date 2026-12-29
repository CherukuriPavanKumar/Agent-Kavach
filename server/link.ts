// The server's side of the connection to the extension.
// Passes on each request and brings back its result, or a plain reason why there is none.
import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import type { AddressInfo } from "node:net";
import { WebSocket, type WebSocketServer } from "ws";
import { parseLinkMessage, type ToolRequest, type ToolResult } from "../shared/messages.ts";
import { refuse } from "../shared/refusals.ts";
import { readKey } from "./key-file.ts";
import { checkExtension, openServer, send, serverPort } from "./listen.ts";

const CONNECT_WAIT_MS = 35_000; // the extension tries every 30 seconds
const RESULT_WAIT_MS = 110_000; // longer than an approval, shorter than Claude Code's 2 minutes

type Options = { port?: number; onRawMessage?: (data: string) => void };

export class ExtensionLink {
  #port: number;
  #onRawMessage: (data: string) => void;
  #sessionId = randomUUID(); // stays the same when the extension reconnects
  #opening: Promise<WebSocketServer | null> | null = null;
  #server: WebSocketServer | null = null;
  #extension: WebSocket | null = null; // set only after it has proved it has the key
  #results = new Map<string, (result: ToolResult) => void>(); // requests still waiting, by requestId
  #events = new EventEmitter(); // "connected", when the extension has proved itself
  #closing = new AbortController();
  #lastRead: Promise<unknown> = Promise.resolve(); // of the key file

  constructor({ port = serverPort(), onRawMessage = () => {} }: Options = {}) {
    this.#port = port;
    this.#onRawMessage = onRawMessage;
    // Listen early, so the extension is usually connected before the first request.
    void this.#listenIfPaired();
  }

  /** Where the server is listening, or null if it isn't. */
  address(): AddressInfo | null {
    return (this.#server?.address() as AddressInfo | undefined) ?? null;
  }

  /** Never throws: every problem comes back as a refusal. */
  async send(request: ToolRequest, signal: AbortSignal): Promise<ToolResult> {
    try {
      // Without a key we don't listen, so the setup command can use the port.
      if (!(await this.#readKeyInTurn())) return refuse("not_paired");
      if (!(await this.#listen())) return refuse("busy");
      const extension = this.#extension ?? (await this.#waitForExtension(signal));
      if (signal.aborted) return refuse("cancelled");
      if (!extension) return refuse("not_connected");
      return await this.#ask(extension, request, signal);
    } catch {
      return refuse("internal");
    }
  }

  /** One after another. Reading a file can take longer for one request than for the next, which would then overtake it. */
  #readKeyInTurn(): Promise<string | null> {
    const reading = this.#lastRead.then(readKey);
    this.#lastRead = reading.catch(() => {}); // a problem with one read doesn't stop the next
    return reading;
  }

  async close(): Promise<void> {
    this.#closing.abort();
    const server = await this.#opening;
    if (!server) return;
    for (const socket of server.clients) socket.terminate();
    await new Promise((done) => server.close(done));
    this.#server = null;
  }

  async #listenIfPaired(): Promise<void> {
    const key = await readKey().catch(() => null); // send() reads it again and reports any problem
    if (key) await this.#listen();
  }

  /** Opens the port if it isn't open. Calls made at the same time share one attempt. */
  async #listen(): Promise<boolean> {
    if (this.#closing.signal.aborted) return false;
    this.#opening ??= openServer(this.#port);
    const server = await this.#opening;
    if (!server) {
      this.#opening = null; // so the next call tries again
      return false;
    }
    if (!this.#server) {
      this.#server = server;
      server.on("connection", (socket) => void this.#meet(socket));
    }
    return true;
  }

  /** Checks a new connection, then starts using it in place of any earlier one. */
  async #meet(socket: WebSocket): Promise<void> {
    socket.on("message", (data) => this.#onRawMessage(data.toString()));
    const proven = await checkExtension(socket);
    if (!proven) return;
    await proven.welcome(this.#sessionId);
    if (socket.readyState !== WebSocket.OPEN) return;

    socket.on("message", (data) => {
      const message = parseLinkMessage(data.toString());
      if (message?.t === "result") this.#results.get(message.requestId)?.(message.result);
      else if (message?.t !== "keepalive") socket.terminate(); // the extension never sends anything else
    });
    socket.on("close", () => {
      if (this.#extension === socket) this.#extension = null;
    });
    this.#extension?.close();
    this.#extension = socket;
    this.#events.emit("connected");
  }

  async #waitForExtension(signal: AbortSignal): Promise<WebSocket | null> {
    const giveUp = AbortSignal.any([signal, this.#closing.signal, AbortSignal.timeout(CONNECT_WAIT_MS)]);
    await once(this.#events, "connected", { signal: giveUp }).catch(() => {});
    return this.#extension;
  }

  /** Sends one request, once. It is never repeated, because a lost click may already have happened. */
  #ask(extension: WebSocket, request: ToolRequest, signal: AbortSignal): Promise<ToolResult> {
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const finish = (result: ToolResult) => {
        clearTimeout(timer);
        extension.off("close", onClose);
        signal.removeEventListener("abort", onCancel);
        this.#results.delete(requestId);
        resolve(result);
      };
      const onClose = () => finish(refuse("interrupted"));
      const onCancel = () => {
        send(extension, { t: "cancel", requestId });
        finish(refuse("cancelled"));
      };
      const timer = setTimeout(() => {
        send(extension, { t: "cancel", requestId }); // so it can't still act after we've given up
        finish(refuse("interrupted"));
      }, RESULT_WAIT_MS);

      extension.on("close", onClose);
      signal.addEventListener("abort", onCancel);
      this.#results.set(requestId, finish);
      send(extension, { t: "request", requestId, request });
    });
  }
}
