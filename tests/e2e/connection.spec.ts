import { once } from "node:events";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { readKey } from "../../server/key-file.ts";
import { ExtensionLink } from "../../server/link.ts";
import { refuse } from "../../shared/refusals.ts";
import { SETUP_COMMAND } from "../../shared/start.ts";
import { startKavach, typeNumber } from "./harness.ts";
import { openTab } from "./shared.ts";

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

test("pairs when you type the number from the terminal", async () => {
  await kavach.pair();
  if (process.platform !== "win32") { // Windows has no such modes. server/key-file.test.ts checks its permissions.
    expect((await stat(path.join(kavach.home, "pairing.key"))).mode & 0o777).toBe(0o600);
  }

  link = new ExtensionLink({ port: kavach.port });
  const panel = await kavach.openPanel(); // opening the panel makes Kavach connect at once
  expect(await link.send({ tool: "read_page" }, never)).toEqual(refuse("locked"));
  await expect(panel.locator("#status")).toHaveText("Connected");
});

test("a No pairs nothing, and Kavach doesn't ask again until you want it", async () => {
  const command = kavach.startPairCommand();
  try {
    const panel = await kavach.openPanel();
    await panel.getByRole("button", { name: "Connect" }).waitFor();
    expect(command.output()).not.toContain("Your number"); // there is none before "Connect"
    await panel.getByRole("button", { name: "No", exact: true }).click();
    await expect(panel.locator("#pairing")).toBeHidden();
    await expect.poll(command.output).toContain("Nothing was connected");
    await panel.waitForTimeout(3000); // longer than the time between two tries
    await expect(panel.locator("#pairing")).toBeHidden();
    await expect(panel.locator("#status")).toHaveText("Not paired");
    expect(await readKey()).toBe(null);
    expect(await panel.evaluate(() => chrome.storage.local.get())).toEqual({});

    await expect(panel.locator("#start")).toContainText("You pressed “No”");
    await panel.getByRole("button", { name: "Try again" }).click();
    await panel.getByRole("button", { name: "Connect" }).waitFor();
    await panel.getByRole("button", { name: "No", exact: true }).click();
    await panel.locator("#start").waitFor();
    await openTab(panel, "Settings"); // the other way
    await panel.getByRole("button", { name: "Pair", exact: true }).click();
    await panel.getByRole("button", { name: "Connect" }).waitFor();
  } finally {
    command.stop();
  }
});

test("the panel never has the number, and a wrong one is used up at the first try", async () => {
  const command = kavach.startPairCommand();
  try {
    const panel = await kavach.openPanel();
    await panel.getByRole("button", { name: "Connect" }).click();
    const number = await command.number;
    const digits = number.replace(" ", "");
    await panel.getByLabel("Number in your terminal").waitFor();
    const known = (await panel.content()) + JSON.stringify(await kavach.ask({ do: "status" }));
    expect(known).toContain('"step":"type"'); // it does tell the panel to ask
    expect(known.replaceAll(" ", "")).not.toContain(digits);

    const wrong = digits.startsWith("1") ? digits.replace("1", "2") : digits.replace(/^./, "1");
    await typeNumber(panel, wrong);
    await expect(panel.locator("#pairing")).toContainText("wasn't the number");
    expect(await readKey()).toBe(null);
    expect(await panel.evaluate(() => chrome.storage.local.get())).toEqual({});

    // The first number doesn't work any more, because "Connect" makes a new one.
    await panel.getByRole("button", { name: "Connect" }).click();
    await expect.poll(() => command.output().match(/Your number is/g)?.length).toBe(2);
    expect(command.output().split("Your number is").at(-1)).not.toContain(number);
    await typeNumber(panel, number);
    await expect(panel.locator("#pairing")).toContainText("wasn't the number");
    expect(await readKey()).toBe(null);
  } finally {
    command.stop();
  }
});

test("a new user's first agent is found at once, not at the next half minute", async () => {
  test.setTimeout(60_000);
  await kavach.pair();
  const panel = await kavach.openPanel();
  await panel.getByLabel("New passphrase").fill("maple-tiger-ocean-violin");
  await panel.getByLabel("Type it again").fill("maple-tiger-ocean-violin");
  await panel.getByRole("button", { name: "Create my vault" }).click();
  await panel.getByRole("heading", { name: "Restart Claude Code" }).waitFor();
  await panel.waitForTimeout(31_000); // after pairing, Kavach looks more often for half a minute

  link = new ExtensionLink({ port: kavach.port });
  await expect(panel.locator("#status")).toHaveText("Connected", { timeout: 10_000 }); // measured: 1 to 6 seconds, up to 30 before
});

test("without a setup, a new user is told to start it again, and not to choose a passphrase yet", async () => {
  const panel = await kavach.openPanel();
  await expect(panel.locator("#start")).toContainText("Step 3 of 4");
  await expect(panel.locator("#start")).toContainText("Setup isn't running", { timeout: 10_000 });
  await expect(panel.locator("#start")).toContainText(SETUP_COMMAND);
  await expect(panel.getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(panel.locator("#create")).toBeHidden();
  const command = kavach.startPairCommand(); // and when it runs, the panel goes on by itself
  await panel.getByRole("button", { name: "Connect" }).waitFor();
  command.stop();
});

test("a number that is too old doesn't pair", async () => {
  await kavach.close();
  kavach = await startKavach({ pairNumberMs: 2000 });
  const command = kavach.startPairCommand();
  try {
    const panel = await kavach.openPanel();
    await panel.getByRole("button", { name: "Connect" }).click();
    await command.number;
    await panel.getByLabel("Number in your terminal").waitFor();
    await expect(panel.locator("#pairing")).toContainText("minutes are over");
    await expect(panel.getByLabel("Number in your terminal")).toBeHidden();
    expect(await readKey()).toBe(null);
  } finally {
    command.stop();
  }
});

test("a paired Kavach is asked nothing until you press Pair again, and keeps its pairing until then", async () => {
  await kavach.pair();
  const oldKey = await readKey();
  const command = kavach.startPairCommand();
  const panel = await kavach.openPanel(); // makes Kavach connect at once
  await expect.poll(command.output).toContain("Pair again");
  await expect(panel.locator("#pairing")).toBeHidden();
  expect(command.output()).not.toContain("Your number");
  expect(await readKey()).toBe(oldKey);

  await openTab(panel, "Settings");
  await panel.getByRole("button", { name: "Pair again" }).click();
  await panel.getByRole("button", { name: "Connect" }).click();
  const number = await command.number;
  expect(await readKey()).toBe(oldKey);
  await typeNumber(panel, number);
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
