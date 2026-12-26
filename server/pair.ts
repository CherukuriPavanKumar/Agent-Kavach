// The pair command. You type the code from Kavach's side panel, and both sides turn it into the
// same secret key. The code and the key are never sent over the connection.
import { once } from "node:events";
import { createInterface } from "node:readline/promises";
import type { WebSocket } from "ws";
import { keyFromCode } from "../shared/handshake.ts";
import { writeKey } from "./key-file.ts";
import { checkExtension, openServer, serverPort } from "./listen.ts";

const CONNECT_WAIT_MS = 20_000; // the extension tries every 2 seconds while it shows a code

/** Gives null when paired, or a plain reason why not. */
async function pair(code: string): Promise<string | null> {
  const server = await openServer(serverPort());
  if (!server) return "Kavach's port is in use. Close any agent that is using Kavach, then try again.";
  try {
    const [socket] = (await once(server, "connection", {
      signal: AbortSignal.timeout(CONNECT_WAIT_MS),
    }).catch(() => [null])) as [WebSocket | null];
    if (!socket) return "Chrome didn't connect. Is Kavach's side panel open and showing a code?";

    const proven = await checkExtension(socket, (a, b) => keyFromCode(code, a, b));
    if (!proven) return `The code didn't match. Press "Pair" in the side panel for a new one, then try again.`;

    await writeKey(proven.key);
    const closed = once(socket, "close");
    await proven.welcome("pairing");
    socket.close(); // closes only after the welcome has been delivered
    await closed;
    return null;
  } finally {
    server.close();
  }
}

const terminal = createInterface({ input: process.stdin, output: process.stdout });
const code = await terminal.question("Type the code from Kavach's side panel: ");
terminal.close();

const problem = await pair(code);
console.log(problem ?? "Paired.");
if (problem) process.exitCode = 1;
