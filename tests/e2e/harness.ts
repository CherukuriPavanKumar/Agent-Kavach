// Starts everything a browser test needs: the real extension, its own port and its own key folder.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import type { PanelAnswer, PanelRequest } from "../../extension/panel-messages.ts";
import { buildExtension } from "../../scripts/build-extension.ts";
import { startServer } from "./agent.ts";
import { launchWithExtension, stopWorker } from "./browser.ts";

export const PASSPHRASE = "maple-tiger-ocean-violin-desk";

export async function startKavach({ pairNumberMs }: { pairNumberMs?: number } = {}) {
  const base = await mkdtemp(path.join(tmpdir(), "kavach-e2e-"));
  const home = path.join(base, "home");
  const extensionDir = path.join(base, "extension");
  const port = await freePort();
  process.env.KAVACH_HOME = home; // for an ExtensionLink made inside a test

  await buildExtension({ out: extensionDir, port, approvalMs: 6000, passAskMs: 15_000, pairNumberMs });
  const profile = path.join(base, "profile"); // Chrome's own folder, where the vault is saved
  let browser = await launchWithExtension(extensionDir, profile);
  const { extensionId } = browser;

  /** Opens the side panel's page in a tab, because Playwright can't click Chrome's own toolbar. */
  async function openPanel() {
    const page = await browser.context.newPage();
    await page.goto(`chrome-extension://${extensionId}/panel/panel.html`);
    return page;
  }

  /** Starts the real pair command. "number" is the first one it shows, and "finished" its exit code. */
  function startPairCommand() {
    const command = spawn(process.execPath, ["scripts/pair.ts"], {
      env: { ...process.env, KAVACH_HOME: home, KAVACH_PORT: String(port) },
    });
    let output = "";
    const finished = once(command, "close").then(([exitCode]) => exitCode as number | null);
    const number = new Promise<string>((resolve, reject) => {
      const listen = (data: unknown) => {
        output += data;
        const found = /Your number is +(\d{3} \d{3})/.exec(output);
        if (found) resolve(found[1]!);
      };
      command.stdout.on("data", listen);
      command.stderr.on("data", listen);
      void finished.then(() => reject(new Error(`No number: ${output}`)));
    });
    number.catch(() => {}); // a test may never ask for it
    return { number, finished, output: () => output, stop: () => command.kill() };
  }

  async function pair() {
    const command = startPairCommand();
    const panel = await openPanel();
    await panel.getByRole("button", { name: "Connect" }).click();
    await typeNumber(panel, await command.number);
    if ((await command.finished) !== 0) throw new Error(`Pairing failed: ${command.output()}`);
    await panel.close();
  }

  /** Creates the vault, or unlocks the one there is. */
  async function unlock() {
    const panel = await openPanel();
    const create = panel.getByLabel("New passphrase");
    const locked = panel.getByLabel("Passphrase", { exact: true });
    await create.or(locked).filter({ visible: true }).waitFor();
    if (await create.isVisible()) {
      await create.fill(PASSPHRASE);
      await panel.getByLabel("Type it again").fill(PASSPHRASE);
      await panel.getByRole("button", { name: "Create my vault" }).click();
    } else {
      await locked.fill(PASSPHRASE);
      await panel.getByRole("button", { name: "Unlock" }).click();
    }
    await panel.getByRole("button", { name: "Lock now" }).waitFor();
    await panel.close();
  }

  /** Closes all tabs and forgets everything except the pairing. */
  async function startOver() {
    const panel = await openPanel();
    for (const page of browser.context.pages()) if (page !== panel) await page.close();
    await panel.evaluate(async () => {
      const pairing = await chrome.storage.local.get("pairingKey");
      await chrome.storage.session.clear();
      await chrome.storage.local.clear();
      await chrome.storage.local.set(pairing);
    });
    await browser.context.newPage(); // the browser would close with its last tab
    await panel.close();
  }

  /** Asks the worker for something, as the panel does. For setting up a test quickly. */
  async function ask(request: PanelRequest): Promise<PanelAnswer> {
    const panel = await openPanel();
    const answer = await panel.evaluate((request): Promise<PanelAnswer> => chrome.runtime.sendMessage(request), request);
    await panel.close();
    if (answer.problem) throw new Error(answer.problem);
    return answer;
  }

  /** Starts a new agent session, and waits until the extension has connected to it. */
  async function startAgent() {
    const agent = await startServer({ KAVACH_HOME: home, KAVACH_PORT: String(port) });
    const panel = await openPanel();
    const connected = panel.locator("#status", { hasText: /^Connected$/ });
    // Opening the panel makes Kavach try at once, in case the server wasn't ready the first time.
    while (!(await connected.waitFor({ state: "attached", timeout: 1000 }).then(() => true, () => false))) await panel.reload();
    await panel.close();
    return agent;
  }

  /** Closes the browser and starts it again with the same profile, as a person would. */
  async function restartBrowser() {
    await browser.close();
    browser = await launchWithExtension(extensionDir, profile);
  }

  return {
    get context() {
      return browser.context; // a new one after each restart
    },
    extensionId,
    home,
    port,
    openPanel,
    startPairCommand,
    pair,
    unlock,
    startOver,
    ask,
    startAgent,
    restartBrowser,
    stopWorker: () => stopWorker(browser.context, extensionId),
    async close() {
      await browser.close();
      await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // Windows locks files for a moment
    },
  };
}

/** Types the terminal's number into the panel, as the user does after "Connect". */
export async function typeNumber(panel: Page, number: string): Promise<void> {
  await panel.getByLabel("Number in your terminal").fill(number);
  await panel.getByRole("button", { name: "Confirm" }).click();
}

export async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}
