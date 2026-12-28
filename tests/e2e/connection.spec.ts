import { once } from "node:events";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { readKey } from "../../server/key-file.ts";
import { ExtensionLink } from "../../server/link.ts";
import { refuse } from "../../shared/refusals.ts";
import { startKavach } from "./harness.ts";

let kavach: Awaited<ReturnType<typeof startKavach>>;
let link: ExtensionLink | null = null;
const never = new AbortController().signal;

test.beforeEach(async () => {
  kavach = await startKavach();
});
test.afterEach(async () => {
  await link?.close();
  link = null;
  await kavach.close();
});

test("pairs when you say that both numbers are the same", async () => {
  await kavach.pair();
  if (process.platform !== "win32") { // Windows has no such modes. server/key-file.test.ts checks its permissions.
    expect((await stat(path.join(kavach.home, "pairing.key"))).mode & 0o777).toBe(0o600);
  }

  link = new ExtensionLink({ port: kavach.port });
  const panel = await kavach.openPanel(); // opening the panel makes Kavach connect at once
  expect(await link.send({ tool: "read_page" }, never)).toEqual(refuse("locked"));
  await expect(panel.locator("#status")).toHaveText("Connected");
});

test("a No pairs nothing, and Kavach doesn't ask again until you press Pair", async () => {
  const command = kavach.startPairCommand();
  try {
    const panel = await kavach.openPanel();
    await panel.locator("#number").waitFor();
    expect(await readKey()).toBe(null);
    await panel.getByRole("button", { name: "No", exact: true }).click();
    await expect(panel.locator("#pairing")).toBeHidden();
    await expect.poll(command.output).toContain("Not connected");
    await panel.waitForTimeout(3000); // longer than the time between two tries
    await expect(panel.locator("#pairing")).toBeHidden();
    await expect(panel.locator("#status")).toHaveText("Not paired");
    expect(await readKey()).toBe(null);
    expect(await panel.evaluate(() => chrome.storage.local.get())).toEqual({});

    await panel.getByRole("button", { name: "Pair", exact: true }).click();
    await panel.locator("#number").waitFor();
  } finally {
    command.stop();
  }
});

test("a paired Kavach is asked nothing until you press Pair again, and keeps its pairing until then", async () => {
  await kavach.pair();
  const oldKey = await readKey();
  const command = kavach.startPairCommand();
  const panel = await kavach.openPanel(); // makes Kavach connect at once
  await expect.poll(command.output).toContain("paired already");
  await expect(panel.locator("#pairing")).toBeHidden();
  expect(command.output()).not.toContain("Your number");
  expect(await readKey()).toBe(oldKey);

  await panel.getByRole("button", { name: "Pair again" }).click();
  await expect(panel.locator("#number")).toHaveText(await command.number);
  expect(await readKey()).toBe(oldKey);
  await panel.getByRole("button", { name: "Connect" }).click();
  expect(await command.finished).toBe(0);
  const newKey = await readKey();
  expect(newKey).not.toBe(oldKey);
  expect(await panel.evaluate(() => chrome.storage.local.get("pairingKey"))).toEqual({ pairingKey: newKey });
});

test("reconnects after a worker stop", async () => {
  test.setTimeout(90_000);
  await kavach.pair();
  let proofs = 0; // the extension sends one for each connection
  link = new ExtensionLink({
    port: kavach.port,
    onRawMessage: (data) => {
      if (data.includes('"t":"proof"')) proofs++;
    },
  });
  const panel = await kavach.openPanel();
  expect(await link.send({ tool: "read_page" }, never)).toEqual(refuse("locked"));
  await panel.close(); // an open panel would wake the worker, and here nobody helps it

  await kavach.stopWorker();
  const started = Date.now();
  expect(await link.send({ tool: "read_page" }, never)).toEqual(refuse("locked"));
  expect(Date.now() - started).toBeLessThan(35_000);
  expect(proofs).toBe(2); // proves it really disconnected and came back
});

test("a script in a web page can't use the panel's messages", async () => {
  const site = createServer((_request, response) => response.end("<h1>A page</h1>")).listen(0, "127.0.0.1");
  await once(site, "listening");
  try {
    const page = await kavach.context.newPage();
    await page.goto(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`);
    const panel = await kavach.openPanel();

    // Runs in the page as Kavach's own content script would.
    const seen = await panel.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: "http://127.0.0.1/*" });
      const [run] = await chrome.scripting.executeScript({
        target: { tabId: tab!.id! },
        func: async () => ({
          answer: await chrome.runtime.sendMessage({ do: "pair_again" }).catch(() => null),
          storage: await chrome.storage.local.get().then(() => "readable", () => "blocked"),
        }),
      });
      return run!.result;
    });
    expect(seen?.answer ?? null).toBe(null);
    expect(seen?.storage).toBe("blocked");
    await expect(panel.locator("#status")).toHaveText("Not paired");
  } finally {
    site.close();
  }
});
