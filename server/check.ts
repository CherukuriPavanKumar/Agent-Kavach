// Finds out whether the extension is there and has the right key, without starting an agent session.
import { once } from "node:events";
import type { WebSocket } from "ws";
import { readKey } from "./key-file.ts";
import { checkExtension, openServer, serverPort } from "./listen.ts";

export type Connection = "connected" | "wrong_key" | "nobody" | "busy" | "no_key";

const WAIT_MS = 35_000; // the extension tries every 30 seconds

export async function checkConnection({ port = serverPort(), waitMs = WAIT_MS } = {}): Promise<Connection> {
  if (!(await readKey())) return "no_key";
  const server = await openServer(port);
  if (!server) return "busy";
  try {
    const [socket] = (await once(server, "connection", { signal: AbortSignal.timeout(waitMs) }).catch(() => [null])) as [WebSocket | null];
    if (!socket) return "nobody";
    const proven = await checkExtension(socket);
    socket.terminate(); // before the welcome, which would start a new agent session
    return proven ? "connected" : "wrong_key";
  } finally {
    for (const socket of server.clients) socket.terminate();
    await new Promise((done) => server.close(done));
  }
}
