// Runs setup as a new user would, without touching the real Chrome, vault, Claude Code settings or Kavach.
// Everything goes into dist/try, which gets its own home folder, and Kavach gets another port.
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildPackage } from "./build-package.ts";

const PORT = 47821;
const folder = path.resolve(import.meta.dirname, "../dist/try");
const home = path.join(folder, "home");

// Elsewhere, Chrome finds its profile without the home folder, so this would reach the real one.
if (process.platform !== "linux") {
  console.error("This works only on Linux. On another system, use a second user account.");
  process.exit(1);
}

await mkdir(home, { recursive: true });
await buildPackage({ out: path.join(folder, "package"), port: PORT });

const own = { HOME: home, KAVACH_PORT: String(PORT) };
const env: NodeJS.ProcessEnv = { ...process.env, ...own };
for (const name of ["XDG_CONFIG_HOME", "CHROME_CONFIG_HOME", "CLAUDE_CONFIG_DIR", "KAVACH_HOME"]) delete env[name]; // these would lead to the real folders
const setup = spawnSync("node", [path.join(folder, "package/kavach.mjs"), "setup"], { env, stdio: "inherit" });
if (setup.status !== 0) process.exit(setup.status ?? 1);

const settings = path.join(folder, "claude.json");
const kavach = { command: "node", args: [path.join(home, "Kavach/server.mjs")], env: own };
await writeFile(settings, JSON.stringify({ mcpServers: { kavach } }, null, 2));
console.log(`
This was a trial. Your own Claude Code doesn't know this Kavach, so instead of restarting it, run:

  claude --strict-mcp-config --mcp-config "${settings}"

To start over, close the trial's browser and delete ${folder}`);
