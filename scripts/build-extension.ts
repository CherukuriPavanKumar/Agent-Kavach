// Turns the extension's TypeScript into JavaScript that Chrome can load.
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { build, type BuildOptions } from "esbuild";
import { APPROVAL_MS, PAIR_NUMBER_MS, PASS_ASK_MS, PORT } from "../shared/config.ts";

const source = path.resolve(import.meta.dirname, "../extension");

const modules = ["worker/main.ts", "panel/panel.ts", "approval/approval.ts", "welcome/welcome.ts"];
const contentScripts = ["content/main.ts", "content/your-turn.ts"]; // Chrome runs these as plain scripts, not as modules
const copied = ["manifest.json", "panel/panel.html", "panel/look.css", "panel/panel.css", "approval/approval.html", "welcome/welcome.html", "welcome/welcome.css", "fonts", "icons"];

type Options = { out: string; port?: number; approvalMs?: number; passAskMs?: number; pairNumberMs?: number };

export async function buildExtension(chosen: Options): Promise<void> {
  const { out, port = PORT, approvalMs = APPROVAL_MS, passAskMs = PASS_ASK_MS, pairNumberMs = PAIR_NUMBER_MS } = chosen;
  await rm(out, { recursive: true, force: true }); // so files we no longer build don't linger
  const options: BuildOptions = {
    outbase: source, // keeps the worker/, panel/ and content/ folders
    outdir: out,
    bundle: true,
    target: "chrome140", // the manifest's minimum: older ones can't close storage.local to content scripts
    define: {
      KAVACH_PORT: String(port),
      KAVACH_APPROVAL_MS: String(approvalMs),
      KAVACH_PASS_ASK_MS: String(passAskMs),
      KAVACH_PAIR_NUMBER_MS: String(pairNumberMs),
    },
    logLevel: "warning",
  };
  await build({ ...options, format: "esm", entryPoints: modules.map((file) => path.join(source, file)) });
  await build({ ...options, format: "iife", entryPoints: contentScripts.map((file) => path.join(source, file)) });
  for (const file of copied) {
    await mkdir(path.dirname(path.join(out, file)), { recursive: true });
    await cp(path.join(source, file), path.join(out, file), { recursive: true });
  }
}

// Run directly: npm run build
if (import.meta.main) {
  const out = path.resolve(import.meta.dirname, "../dist/extension");
  await buildExtension({ out });
  console.log(`Built the extension in ${out}`);
}
