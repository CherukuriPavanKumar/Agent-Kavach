// Opens the local port, and checks that whoever connects really is Kavach's extension.
// Used by both the server and the pair command.
import { once } from "node:events";
import { WebSocketServer, type WebSocket } from "ws";
import { EXTENSION_ID, PORT } from "../shared/config.ts";
import { checkProof, newNonce, prove } from "../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage } from "../shared/messages.ts";

const PROOF_WAIT_MS = 5000;

/** The usual port. Tests set KAVACH_PORT so they don't disturb a running Kavach. */
export function serverPort(): number {
  return Number(process.env.KAVACH_PORT ?? PORT);
}

/** Starts listening. Gives null if the port is already in use. */
export async function openServer(port: number): Promise<WebSocketServer | null> {
  const server = new WebSocketServer({
    host: "127.0.0.1",
    port,
    // Chrome sets the origin itself, so a website can't pretend to be the extension.
    verifyClient: ({ origin }, done) => done(origin === `chrome-extension://${EXTENSION_ID}`, 403),
  });
  try {
    await once(server, "listening");
    return server;
  } catch {
    return null;
  }
}

/** The extension has proved it has the key. The server's own proof goes out with the welcome. */
export type Proven = { key: string; welcome(sessionId: string): Promise<void> };

/**
 * Says hello and checks the extension's proof. Anything else closes the connection and gives null.
 * `keyFor` finds the key to check with, and gives null if there isn't one.
 */
export async function checkExtension(
  socket: WebSocket,
  keyFor: (serverNonce: string, extensionNonce: string) => Promise<string | null>,
): Promise<Proven | null> {
  socket.on("error", () => {}); // a broken connection also closes, and closing is what we act on
  const refuseEarly = () => socket.terminate();
  try {
    const serverNonce = newNonce();
    send(socket, { t: "hello", nonce: serverNonce });

    const [data] = await once(socket, "message", { signal: AbortSignal.timeout(PROOF_WAIT_MS) });
    socket.on("message", refuseEarly); // nothing more may arrive before the welcome
    const message = parseLinkMessage(data.toString());
    if (message?.t !== "proof") throw new Error("Expected a proof");

    const key = await keyFor(serverNonce, message.nonce);
    if (!key || !(await checkProof(message.proof, key, "extension", serverNonce, message.nonce))) {
      throw new Error("Wrong key");
    }
    return {
      key,
      async welcome(sessionId) {
        const proof = await prove(key, "server", serverNonce, message.nonce);
        socket.off("message", refuseEarly);
        send(socket, { t: "welcome", proof, sessionId });
      },
    };
  } catch {
    socket.terminate();
    return null;
  }
}

export function send(socket: WebSocket, message: LinkMessage): void {
  socket.send(JSON.stringify(message));
}
