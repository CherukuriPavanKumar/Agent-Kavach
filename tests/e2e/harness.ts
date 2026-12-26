// Starts everything a browser test needs: the real extension, its own port and its own key folder.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildExtension } from "../../scripts/build-extension.ts";
import { launchWithExtension, stopWorker } from "./browser.ts";

export async function startKavach() {
  const base = await mkdtemp(path.join(tmpdir(), "kavach-e2e-"));
  const home = path.join(base, "home");
  const extensionDir = path.join(base, "extension");
  const port = await freePort();
  process.env.KAVACH_HOME = home; // for an ExtensionLink made inside a test

  await buildExtension({ out: extensionDir, port, approvalMs: 3000 });
  const { context, extensionId, close } = await launchWithExtension(extensionDir);

  /** Opens the side panel's page in a tab, because Playwright can't click Chrome's own toolbar. */
  async function openPanel() {
    const page = await context.newPage();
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

  return {
    context,
    extensionId,
    home,
    port,
    openPanel,
    runPairCommand,
    pair,
    stopWorker: () => stopWorker(context, extensionId),
    async close() {
      await close();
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
