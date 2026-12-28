// Builds the package that users get: plain JavaScript that needs no building and no other packages.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { buildExtension } from "./build-extension.ts";

const root = path.resolve(import.meta.dirname, "..");
const bundledPackages = ["@modelcontextprotocol/server", "ws", "zod"]; // their licences must come along

// Some of these packages still use "require", which a JavaScript module doesn't have by itself.
const banner = 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);';

type Options = { out: string; port?: number; approvalMs?: number; passAskMs?: number };

export async function buildPackage({ out, ...forExtension }: Options): Promise<void> {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await buildExtension({ out: path.join(out, "extension"), ...forExtension });
  const options = { bundle: true, platform: "node", format: "esm", target: "node18", logLevel: "warning" } as const;
  await build({ ...options, entryPoints: [path.join(root, "server/main.ts")], outfile: path.join(out, "server.mjs"), banner: { js: banner } });
  await build({
    ...options,
    entryPoints: [path.join(root, "setup/main.ts")],
    outfile: path.join(out, "kavach.mjs"),
    banner: { js: `#!/usr/bin/env node\n${banner}` },
  });
  await cp(path.join(root, "LICENSE"), path.join(out, "LICENSE"));
  await cp(path.join(root, "README.md"), path.join(out, "README.md"));
  await writeFile(path.join(out, "OTHER-LICENSES"), await otherLicences());

  const { version, license } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  const about = {
    name: "agent-kavach",
    version,
    description: "A privacy layer between an AI agent and your browser.",
    license,
    private: true, // so "npm publish" refuses, until we decide to publish
    type: "module",
    bin: { "agent-kavach": "kavach.mjs", kavach: "kavach.mjs" },
    engines: { node: ">=22" },
  };
  await writeFile(path.join(out, "package.json"), `${JSON.stringify(about, null, 2)}\n`);
}

async function otherLicences(): Promise<string> {
  const texts = bundledPackages.map(async (name) => `${name}\n\n${await readFile(path.join(root, "node_modules", name, "LICENSE"), "utf8")}`);
  return (await Promise.all(texts)).join("\n----\n\n");
}

// Run directly: npm run package
if (import.meta.main) {
  const out = path.join(root, "dist/package");
  await buildPackage({ out });
  console.log(`Built the package in ${out}`);
}
