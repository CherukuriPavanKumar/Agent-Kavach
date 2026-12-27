// Turns the extension's TypeScript into JavaScript that Chrome can load.
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { APPROVAL_MS, PORT } from "../shared/config.ts";

const source = path.resolve(import.meta.dirname, "../extension");

const scripts = ["worker/main.ts", "panel/panel.ts"];
const copied = ["manifest.json", "panel/panel.html", "panel/panel.css"];

type Options = { out: string; port?: number; approvalMs?: number };

export async function buildExtension({ out, port = PORT, approvalMs = APPROVAL_MS }: Options): Promise<void> {
  await rm(out, { recursive: true, force: true }); // so files we no longer build don't linger
  await build({
    entryPoints: scripts.map((file) => path.join(source, file)),
    outbase: source, // keeps the worker/ and panel/ folders
    outdir: out,
    bundle: true,
    format: "esm",
    target: "chrome140", // the manifest's minimum: older ones can't close storage.local to content scripts
    define: { KAVACH_PORT: String(port), KAVACH_APPROVAL_MS: String(approvalMs) },
    logLevel: "warning",
  });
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
