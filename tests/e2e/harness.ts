// Starts everything a browser test needs: the real extension, its own port and its own key folder.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PanelAnswer, PanelRequest } from "../../extension/panel-messages.ts";
import { buildExtension } from "../../scripts/build-extension.ts";
import { startServer } from "./agent.ts";
import { launchWithExtension, stopWorker } from "./browser.ts";

const PASSPHRASE = "maple-tiger-ocean-violin-desk";

export async function startKavach() {
  const base = await mkdtemp(path.join(tmpdir(), "kavach-e2e-"));
  const home = path.join(base, "home");
  const extensionDir = path.join(base, "extension");
  const port = await freePort();
  process.env.KAVACH_HOME = home; // for an ExtensionLink made inside a test

  await buildExtension({ out: extensionDir, port, approvalMs: 6000, passAskMs: 15_000 });
  const profile = path.join(base, "profile"); // Chrome's own folder, where the vault is saved
  let browser = await launchWithExtension(extensionDir, profile);
  const { extensionId } = browser;

  /** Opens the side panel's page in a tab, because Playwright can't click Chrome's own toolbar. */
  async function openPanel() {
    const page = await browser.context.newPage();
    await page.goto(`chrome-extension://${extensionId}/panel/panel.html`);
    return page;
  }

  /** Runs the real pair command and types the code into it. */
  async function runPairCommand(code: string) {
    const command = spawn(process.execPath, ["server/pair.ts"], {
      env: { ...process.env, KAVACH_HOME: home, KAVACH_PORT: String(port) },
    });
    let output = "";
    command.stdout.on("data", (data) => (output += data));
    command.stderr.on("data", (data) => (output += data));
    command.stdin.end(`${code}\n`);
    const [exitCode] = await once(command, "close");
    return { exitCode: exitCode as number, output };
  }

  async function pair() {
    const panel = await openPanel();
    await panel.getByRole("button", { name: "Pair" }).click();
    const code = panel.locator("#code");
    await code.waitFor(); // it is hidden until the worker has made the code
    const { exitCode, output } = await runPairCommand(await code.innerText());
    if (exitCode !== 0) throw new Error(`Pairing failed: ${output}`);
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
      await panel.getByRole("button", { name: "Create vault" }).click();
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
    while (!(await connected.waitFor({ timeout: 1000 }).then(() => true, () => false))) await panel.reload();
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
    runPairCommand,
    pair,
    unlock,
    startOver,
    ask,
    startAgent,
    restartBrowser,
    stopWorker: () => stopWorker(browser.context, extensionId),
    async close() {
      await browser.close();
      await rm(base, { recursive: true, force: true });
    },
  };
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}
