// A small website for the browser tests. It answers on http://localhost:<port> and on
// http://127.0.0.1:<port>. The host is different, so to a browser these are two different sites.
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { pdf, readingPages } from "./pages.ts";

const SLOW_MS = 1500;

type Sites = { home: string; otherSite: string; down: string };

/** Every page, by path. A page that needs the site's own addresses is made when asked for. */
const pages: Record<string, string | ((sites: Sites) => string)> = {
  "/": "<title>Home</title><h1>Welcome</h1>",
  "/orders": "<title>Orders</title><h1>Your orders</h1>",
  "/slow": "<title>Slow</title><h1>This page took a while</h1>",
  ...readingPages,
};

/** Where the shop's forms lead. */
const nextPage: Record<string, string> = {
  "/shop/login": "/shop/kettle",
  "/shop/cart-add": "/shop/cart",
  "/shop/checkout": "/shop/address",
  "/shop/address": "/shop/payment",
  "/shop/order": "/shop/done",
};

/** Port 0 means any free one. */
export async function startSite(port = 0) {
  const requests: string[] = []; // such as "GET /orders"
  const logins: Record<string, string>[] = []; // what the login form sent
  const codes: string[] = []; // what the form for a one-time code sent
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname;
    requests.push(`${request.method} ${path}`);
    if (path === "/slow") await sleep(SLOW_MS);
    if (path === "/file.pdf") {
      response.writeHead(200, { "content-type": "application/pdf" }).end(pdf);
      return;
    }
    if (path === "/login" && request.method === "POST") {
      logins.push(Object.fromEntries(new URLSearchParams(await text(request))));
      response.writeHead(303, { location: "/account?session=abc123" }).end();
      return;
    }
    if (path === "/code" && request.method === "POST") {
      codes.push(new URLSearchParams(await text(request)).get("otp") ?? "");
      response.writeHead(303, { location: "/account" }).end();
      return;
    }
    if (nextPage[path] && request.method === "POST") {
      if (path === "/shop/login") logins.push(Object.fromEntries(new URLSearchParams(await text(request))));
      response.writeHead(303, { location: nextPage[path] }).end();
      return;
    }
    if (path === "/sent-on") {
      response.writeHead(302, { location: `${sites.otherSite}/orders?token=abc123` }).end();
      return;
    }
    if (path === "/login-user" && request.method === "POST") {
      response.writeHead(303, { location: "/login-pw" }).end();
      return;
    }
    if (path === "/moved") {
      response.writeHead(302, { location: "/orders?token=abc123" }).end();
      return;
    }
    if (path === "/never-answers") return;
    if (path === "/sent-to-down") {
      response.writeHead(302, { location: `${sites.down}/account?token=abc123` }).end();
      return;
    }
    if (path === "/download") {
      response.writeHead(200, { "content-type": "application/zip", "content-disposition": "attachment; filename=bill.zip" }).end("abc");
      return;
    }
    if (path === "/empty-answer") {
      response.writeHead(204).end();
      return;
    }
    if (path === "/cut-off") {
      response.writeHead(200, { "content-type": "text/html" }).write(`<title>Cut off</title><p>The first half</p>${" ".repeat(2000)}`);
      setTimeout(() => request.socket.destroy(), 200);
      return;
    }
    if (path === "/never-ends") {
      response.writeHead(200, { "content-type": "text/html" }).write("<p>Still loading");
      return;
    }
    if (path.startsWith("/no-site")) response.setHeader("content-security-policy", "sandbox allow-scripts allow-forms");
    const page = pages[path];
    response.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html>${typeof page === "function" ? page(sites) : (page ?? "Not found")}`);
  }).listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const sites: Sites = {
    home: `http://localhost:${address.port}`,
    otherSite: `http://127.0.0.1:${address.port}`,
    down: `http://localhost:${await unusedPort()}`, // a site where nothing answers
  };
  const count = (method: string, path: string) => requests.filter((seen) => seen === `${method} ${path}`).length;

  return {
    ...sites,
    visits: (path: string) => count("GET", path),
    posts: (path: string) => count("POST", path),
    logins: () => logins,
    codes: () => codes,
    forgetVisits: () => void (requests.length = logins.length = codes.length = 0),
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

async function unusedPort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

// Run directly: npm run site. Always the same port, so that a saved login keeps working.
if (import.meta.main) {
  const { home } = await startSite(47900);
  console.log(`The practice site is at ${home}/login\nThe practice shop is at ${home}/shop/login\nPress Ctrl+C to stop it.`);
}
