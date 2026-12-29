import { chromium, errors, type BrowserContext } from "@playwright/test";

// Run with KAVACH_BROWSER=chrome or =brave to use the one installed here, always with a temporary profile.
const installed = { chrome: { channel: "chrome" }, brave: { executablePath: "/usr/bin/brave-browser" } }[
  process.env.KAVACH_BROWSER ?? ""
];

// Playwright turns this blocker off. With it on, pop-ups behave as they do for a person.
const popupBlocker = "--disable-popup-blocking";

/** Starts a browser that has only the given unpacked extension loaded. Without a profile, it is a fresh one. */
export async function launchWithExtension(dir: string, profile = "") {
  try {
    return await launchOnce(dir, profile);
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    // Seen on GitHub's Windows, before a test had begun. If the worker is broken, the second start fails too.
    console.warn("The extension's worker didn't start in time, so the browser is started once more.");
    return launchOnce(dir, profile);
  }
}

async function launchOnce(dir: string, profile: string) {
  const context = installed ? await launchInstalled(dir, profile) : await launchChromium(dir, profile);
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

function launchChromium(dir: string, profile: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext(profile, {
    channel: "chromium",
    ignoreDefaultArgs: [popupBlocker],
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
}

/** Google Chrome and Brave ignore --load-extension, so the extension is loaded through its developer tools. */
async function launchInstalled(dir: string, profile: string): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(profile, {
    ...installed,
    ignoreDefaultArgs: ["--disable-extensions", popupBlocker],
    args: ["--enable-unsafe-extension-debugging"],
  });
  const devtools = await context.browser()!.newBrowserCDPSession();
  // Playwright's types don't list this command yet.
  await devtools.send("Extensions.loadUnpacked" as "Browser.getVersion", { path: dir } as never);
  return context;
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
