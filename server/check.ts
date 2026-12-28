// Finds out whether the extension is there and has the right key, without starting an agent session.
import type { WebSocket } from "ws";
import { readKey } from "./key-file.ts";
import { checkExtension, openServer, serverPort } from "./listen.ts";

export type Connection = "connected" | "wrong_key" | "nobody" | "busy" | "no_key";

const WAIT_MS = 35_000; // the extension tries every 30 seconds

/**
 * Waits for the one that has the key. Another browser may answer first without it, and must not
 * make a pairing that works look broken. So "wrong_key" is only said when the time is up.
 */
export async function checkConnection({ port = serverPort(), waitMs = WAIT_MS } = {}): Promise<Connection> {
  if (!(await readKey())) return "no_key";
  const server = await openServer(port);
  if (!server) return "busy";
  let someoneCame = false;
  try {
    return await new Promise<Connection>((resolve) => {
      setTimeout(() => resolve(someoneCame ? "wrong_key" : "nobody"), waitMs).unref();
      server.on("connection", async (socket: WebSocket) => {
        someoneCame = true;
        const proven = await checkExtension(socket);
        socket.terminate(); // before the welcome, which would start a new agent session
        if (proven) resolve("connected");
      });
    });
  } finally {
    for (const socket of server.clients) socket.terminate();
    await new Promise((done) => server.close(done));
  }
}
