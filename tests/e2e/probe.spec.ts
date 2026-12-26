// The two early tests. The whole design depends on both of them being true.
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { launchWithExtension, stopWorker } from "./browser.ts";
import { startProbeServer } from "../probe/server.ts";

const probeDir = path.resolve("tests/probe");
let browser: Awaited<ReturnType<typeof launchWithExtension>>;

test.beforeEach(async () => {
  browser = await launchWithExtension(probeDir);
});
test.afterEach(async () => {
  await browser.close();
});

async function openProbePage(): Promise<Page> {
  const page = await browser.context.newPage();
  await page.goto(`chrome-extension://${browser.extensionId}/probe.html`);
  return page;
}

/** Sends one message to the probe's background worker and returns its answer. */
function ask(page: Page, message: object) {
  return page.evaluate((m) => chrome.runtime.sendMessage(m), message);
}

test("session storage survives a worker stop", async () => {
  const page = await openProbePage();
  const before = await ask(page, { do: "store", value: "still-here" });
  await stopWorker(browser.context, browser.extensionId);
  const after = await ask(page, { do: "read" });

  expect(after.run).not.toBe(before.run); // proves the worker really restarted
  expect(after.value).toBe("still-here");
});

test("worker can open a WebSocket to 127.0.0.1", async () => {
  const server = await startProbeServer(0);
  try {
    const page = await openProbePage();
    expect(await ask(page, { do: "connect", port: server.port })).toEqual({ reply: "pong" });
  } finally {
    await server.close();
  }
});
