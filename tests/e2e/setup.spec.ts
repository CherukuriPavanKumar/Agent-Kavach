// Setup as a new user has it, in a made-up home folder: the built package, the fixed folder, the pairing and the server.
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect, type BrowserContext } from "@playwright/test";
import { buildExtension } from "../../scripts/build-extension.ts";
import { buildPackage } from "../../scripts/build-package.ts";
import { checkConnection } from "../../server/check.ts";
import { readKey } from "../../server/key-file.ts";
import { EXTENSION_ID } from "../../shared/config.ts";
import { EXAMPLE } from "../../shared/start.ts";
import type { Computer } from "../../setup/computer.ts";
import { connectBrowser, type Desktop } from "../../setup/connect.ts";
import { examine } from "../../setup/doctor.ts";
import { findPlaces } from "../../setup/places.ts";
import { install } from "../../setup/setup.ts";
import type { Terminal } from "../../setup/terminal.ts";
import { startSite } from "../site/server.ts";
import { startServer } from "./agent.ts";
import { launchWithExtension } from "./browser.ts";
import { freePort, PASSPHRASE, typeNumber } from "./harness.ts";

let base: string;
let port: number;
let computer: Computer;
let said: string[];
let terminal: Terminal;
let browser: Awaited<ReturnType<typeof launchWithExtension>> | null = null;

test.beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "kavach setup ")); // a space, as in many Windows names
  port = await freePort();
  const home = path.join(base, "home");
  await mkdir(home);
  process.env.KAVACH_PORT = String(port);
  process.env.KAVACH_HOME = path.join(home, ".config", "kavach");
  const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(home, ".claude") };
  const pack = path.join(base, "package");
  await buildPackage({ out: pack, port });
  const places = findPlaces({ platform: process.platform, env, home })!;
  const browsers = [{ name: "Chrome" as const, version: 158, profile: places.profiles.Chrome, program: "" }];
  computer = { places, env, node: process.versions.node, browsers, claude: null, sandboxProblem: "", isWsl: false, pack }; // setup/commands.test.ts has Claude Code
  said = [];
  terminal = { say: (text = "") => void said.push(text), heading: (text) => void said.push(text), choose: async () => 0 };
});
test.afterEach(async () => {
  await browser?.close();
  browser = null;
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // Windows locks files for a moment
});

const startBrowser = (extension: string) => launchWithExtension(extension, path.join(base, "profile"));

async function openPanel(context: BrowserContext) {
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${EXTENSION_ID}/panel/panel.html`);
  return panel;
}

async function numberInTerminal(): Promise<string> {
  await expect.poll(() => said.join("\n")).toContain("Your number is");
  return /Your number is +(\d{3} \d{3})/.exec(said.join("\n"))![1]!;
}

const connect = () => connectBrowser(terminal, computer, { signal: AbortSignal.timeout(60_000), isNew: false, desktop });
// The clipboard and the browser of whoever runs this test stay as they are. setup/desktop.test.ts tests the real ones.
const desktop: Desktop = { copy: async () => true, openPage: async () => "tab", isRunning: async () => true };

test("a new user: install, add the extension, type the number, choose a passphrase, and read a page", async () => {
  test.setTimeout(90_000);
  expect(await install(terminal, computer)).toBe(true);
  const extension = path.join(computer.places.kavach, "extension");
  const result = connect(); // it waits while the user adds the extension
  await expect.poll(() => said.join("\n")).toContain(extension);

  browser = await startBrowser(extension);
  expect(browser.extensionId).toBe(EXTENSION_ID);
  const panel = await openPanel(browser.context);
  await expect(panel.locator("#pairing .card-label")).toHaveText("Step 3 of 4");
  await expect.poll(() => said.join("\n")).toContain("Step 3 of 4: Connect"); // the terminal is at the same step
  await panel.getByRole("button", { name: "Connect" }).click();
  await typeNumber(panel, await numberInTerminal());
  expect(await result).toBe("connected");

  const key = await readKey();
  await expect(panel.locator("#create .step")).toHaveText("Step 4 of 4");
  await expect(panel.getByLabel("New passphrase")).toBeFocused();
  await panel.getByLabel("New passphrase").fill(PASSPHRASE);
  await panel.getByLabel("Type it again").fill(PASSPHRASE);
  await panel.getByRole("button", { name: "Create my vault" }).click();
  await panel.getByRole("button", { name: "Lock now" }).waitFor();

  // There is one thing to do next, and nothing about logins or passes to choose from.
  await expect(panel.getByRole("heading", { name: "Restart Claude Code" })).toBeVisible();
  await expect(panel.locator("#view-now").getByRole("button")).toHaveCount(1);
  await panel.evaluate(() => Object.assign(navigator.clipboard, { writeText: async (text: string) => void Object.assign(globalThis, { copied: text }) })); // not into the clipboard of whoever runs this
  await panel.getByRole("button", { name: "Copy" }).click();
  await expect(panel.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await panel.evaluate(() => (globalThis as unknown as { copied: string }).copied)).toBe(EXAMPLE);

  const findings = await examine(computer, "connected");
  expect(findings.filter(({ state }) => state === "problem")).toEqual([]);
  expect(JSON.stringify([said, findings])).not.toContain(key);

  // Running setup again changes neither the pairing nor the vault, and asks nothing.
  said = [];
  expect(await install({ ...terminal, choose: () => Promise.reject(new Error("asked")) }, computer)).toBe(true);
  expect(await connect()).toBe("connected");
  expect(said.join("\n")).not.toContain("Your number");
  expect(await readKey()).toBe(key);

  // The installed server works, as the agent would start it.
  const site = await startSite();
  const server = await startServer({ KAVACH_HOME: computer.places.keyFolder, KAVACH_PORT: String(port) }, path.join(computer.places.kavach, "server.mjs"));
  try {
    await expect(panel.locator("#status")).toHaveText("Connected", { timeout: 35_000 });
    await expect(panel.getByRole("heading", { name: "Restart Claude Code" })).toBeHidden(); // that is done, for good
    expect(await server.call("open_page", { address: site.home })).toMatchObject({ ok: true });
    expect(await server.call("read_page")).toMatchObject({ ok: true });
  } finally {
    await server.close();
    await site.close();
  }
});

test("a vault and pairing from another folder stay when the extension is loaded from the fixed one", async () => {
  test.setTimeout(90_000);
  await install(terminal, computer);
  const old = path.join(base, "dist", "extension");
  await buildExtension({ out: old, port });
  browser = await startBrowser(old);
  const result = connect();
  let panel = await openPanel(browser.context);
  await panel.getByRole("button", { name: "Connect" }).click();
  await typeNumber(panel, await numberInTerminal());
  expect(await result).toBe("connected");
  await panel.getByLabel("New passphrase").fill(PASSPHRASE);
  await panel.getByLabel("Type it again").fill(PASSPHRASE);
  await panel.getByRole("button", { name: "Create my vault" }).click();
  await panel.getByRole("button", { name: "Lock now" }).waitFor();
  const key = await readFile(path.join(computer.places.keyFolder, "pairing.key"), "utf8");
  await browser.close();

  browser = await startBrowser(path.join(computer.places.kavach, "extension"));
  const connection = checkConnection();
  panel = await openPanel(browser.context);
  expect(await connection).toBe("connected");
  await panel.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await panel.getByRole("button", { name: "Unlock" }).click();
  await panel.getByRole("button", { name: "Lock now" }).waitFor();
  expect(await readKey()).toBe(key);
});
