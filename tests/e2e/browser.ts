import { chromium, type BrowserContext } from "@playwright/test";

/** Starts a browser that has only the given unpacked extension loaded. Without a profile, it is a fresh one. */
export async function launchWithExtension(dir: string, profile = "") {
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  try {
    const worker =
      context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 10_000 }));
    const extensionId = new URL(worker.url()).host;
    return { context, extensionId, close: () => context.close() };
  } catch (error) {
    await context.close(); // don't leave a browser running when the extension fails to load
    throw error;
  }
}

/** Stops the extension's background worker, as Chrome does when it has been idle. */
export async function stopWorker(context: BrowserContext, extensionId: string): Promise<void> {
  // The command must come from a page of the same extension. The manifest is one that always exists.
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/manifest.json`);
  const devtools = await context.newCDPSession(page);
  await devtools.send("ServiceWorker.enable");
  await devtools.send("ServiceWorker.stopAllWorkers");
  await page.close();
}
