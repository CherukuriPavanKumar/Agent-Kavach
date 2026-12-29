// Another program could take Kavach's port first. It doesn't have the pairing key, so the extension must refuse it.
import { test, expect } from "@playwright/test";
import { WebSocketServer } from "ws";
import { newNonce } from "../../shared/handshake.ts";
import { parseLinkMessage, type LinkMessage } from "../../shared/messages.ts";
import { fingerprint, newHalf, newSecret, seal } from "../../shared/pairing.ts";
import { startKavach, typeNumber } from "./harness.ts";

let kavach: Awaited<ReturnType<typeof startKavach>>;
let server: WebSocketServer | null = null;

test.beforeEach(async () => {
  kavach = await startKavach();
});
test.afterEach(async () => {
  for (const socket of server?.clients ?? []) socket.terminate();
  server?.close();
  server = null;
  await kavach.close();
});

/** A server that answers with a made-up proof, then asks for a page. Resolves when the extension hangs up. */
function fakeServer(): Promise<LinkMessage["t"][]> {
  return new Promise((resolve) => {
    server = new WebSocketServer({ host: "127.0.0.1", port: kavach.port });
    server.on("connection", (socket) => {
      const received: LinkMessage["t"][] = [];
      const say = (message: LinkMessage) => socket.send(JSON.stringify(message));
      say({ t: "hello", nonce: newNonce() });
      socket.on("message", (data) => {
        const type = parseLinkMessage(data.toString())!.t;
        received.push(type);
        if (type !== "proof") return;
        say({ t: "welcome", proof: newNonce(), sessionId: "fake" });
        say({ t: "request", requestId: "1", request: { tool: "read_page" } });
      });
      socket.on("close", () => resolve(received));
    });
  });
}

test("a paired extension won't work for a server without the key", async () => {
  await kavach.pair();
  const received = fakeServer();
  const panel = await kavach.openPanel(); // makes it connect at once
  expect(await received).toEqual(["proof"]); // it hung up, and never answered the request
  await expect(panel.locator("#status")).toHaveText("Paired. Waiting for an agent to start.");
});

test("a program that changes its half after seeing ours gets no number and no key", async () => {
  const mine = await newHalf();
  const other = await newHalf();
  const received: string[] = [];
  const hungUp = new Promise<void>((resolve) => {
    server = new WebSocketServer({ host: "127.0.0.1", port: kavach.port });
    server.on("connection", async (socket) => {
      server?.close(); // to new connections only: Kavach looks again within 2 seconds, and would be "Pairing" once more
      const say = (message: LinkMessage) => socket.send(JSON.stringify(message));
      say({ t: "pair_offer", fingerprint: await fingerprint(mine.half), sealed: newNonce() });
      socket.on("message", (data) => {
        received.push(parseLinkMessage(data.toString())!.t);
        say({ t: "pair_reveal", half: other.half });
      });
      socket.on("close", () => resolve());
    });
  });
  const panel = await kavach.openPanel();
  const connect = panel.getByRole("button", { name: "Connect" });
  await connect.waitFor();
  expect(received).toEqual([]); // our half is sent only after "Connect"
  await connect.click();
  await hungUp;
  expect(received).toEqual(["pair_answer"]);
  await expect(panel.getByLabel("Number in your terminal")).toBeHidden();
  expect(await panel.evaluate(() => chrome.storage.local.get())).toEqual({});
  await expect(panel.locator("#status")).toHaveText("Not paired");
});

test("a program that didn't show the number that you type gets no key", async () => {
  const received: string[] = [];
  server = new WebSocketServer({ host: "127.0.0.1", port: kavach.port });
  server.on("connection", async (socket) => {
    const say = (message: LinkMessage) => socket.send(JSON.stringify(message));
    const mine = await newHalf();
    const secret = newSecret();
    say({ t: "pair_offer", fingerprint: await fingerprint(mine.half), sealed: await seal("server", secret, mine.half) });
    socket.on("message", (data) => {
      const { t } = parseLinkMessage(data.toString())!;
      received.push(t);
      if (t === "pair_answer") say({ t: "pair_reveal", half: mine.half });
      if (t === "pair_typed") say({ t: "pair_open", ...secret });
    });
  });
  const panel = await kavach.openPanel();
  await panel.getByRole("button", { name: "Connect" }).click();
  await typeNumber(panel, "123 456");
  await expect(panel.locator("#pairing")).toContainText("wasn't the number");
  expect(received).toEqual(["pair_answer", "pair_typed"]);
  expect(await panel.evaluate(() => chrome.storage.local.get())).toEqual({});
});
