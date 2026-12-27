// A small website for the browser tests. It answers on http://localhost:<port> and on
// http://127.0.0.1:<port>. The host is different, so to a browser these are two different sites.
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

const SLOW_MS = 1500;

const pages: Record<string, string> = {
  "/": "<title>Home</title><h1>Welcome</h1>",
  "/orders": "<title>Orders</title><h1>Your orders</h1>",
  "/slow": "<title>Slow</title><h1>This page took a while</h1>",
};

export async function startSite() {
  const requests: string[] = []; // such as "GET /orders"
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname;
    requests.push(`${request.method} ${path}`);
    if (path === "/slow") await sleep(SLOW_MS);
    const page = pages[path];
    response.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html>${page ?? "Not found"}`);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const count = (method: string, path: string) => requests.filter((seen) => seen === `${method} ${path}`).length;

  return {
    home: `http://localhost:${port}`,
    otherSite: `http://127.0.0.1:${port}`,
    visits: (path: string) => count("GET", path),
    posts: (path: string) => count("POST", path),
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
