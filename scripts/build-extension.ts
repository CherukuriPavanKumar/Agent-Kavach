// Turns the extension's TypeScript into JavaScript that Chrome can load.
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { build, type BuildOptions } from "esbuild";
import { APPROVAL_MS, PASS_ASK_MS, PORT } from "../shared/config.ts";

const source = path.resolve(import.meta.dirname, "../extension");

const modules = ["worker/main.ts", "panel/panel.ts", "approval/approval.ts"];
const contentScript = "content/main.ts"; // Chrome runs this one as a plain script, not as a module
const copied = ["manifest.json", "panel/panel.html", "panel/panel.css", "approval/approval.html"];

type Options = { out: string; port?: number; approvalMs?: number; passAskMs?: number };

export async function buildExtension(chosen: Options): Promise<void> {
  const { out, port = PORT, approvalMs = APPROVAL_MS, passAskMs = PASS_ASK_MS } = chosen;
  await rm(out, { recursive: true, force: true }); // so files we no longer build don't linger
  const options: BuildOptions = {
    outbase: source, // keeps the worker/, panel/ and content/ folders
    outdir: out,
    bundle: true,
    target: "chrome140", // the manifest's minimum: older ones can't close storage.local to content scripts
    define: { KAVACH_PORT: String(port), KAVACH_APPROVAL_MS: String(approvalMs), KAVACH_PASS_ASK_MS: String(passAskMs) },
    logLevel: "warning",
  };
  await build({ ...options, format: "esm", entryPoints: modules.map((file) => path.join(source, file)) });
  await build({ ...options, format: "iife", entryPoints: [path.join(source, contentScript)] });
  for (const file of copied) {
    await mkdir(path.dirname(path.join(out, file)), { recursive: true });
    await cp(path.join(source, file), path.join(out, file));
  }
}

// Run directly: npm run build
if (import.meta.main) {
  const out = path.resolve(import.meta.dirname, "../dist/extension");
  await buildExtension({ out });
  console.log(`Built the extension in ${out}`);
}
