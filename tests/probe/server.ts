// A tiny WebSocket server that answers "ping" with "pong".
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";

export async function startProbeServer(port: number) {
  const server = new WebSocketServer({ host: "127.0.0.1", port });
  await once(server, "listening");
  server.on("connection", (socket) => {
    socket.on("message", (data) => {
      if (data.toString() === "ping") socket.send("pong");
    });
  });
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

// Run directly: node tests/probe/server.ts
if (import.meta.main) {
  const { port } = await startProbeServer(47821);
  console.log(`Probe server is waiting on 127.0.0.1:${port}. Press Ctrl+C to stop it.`);
}
