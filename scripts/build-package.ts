// Builds the package that users get: plain JavaScript that needs no building and no other packages.
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { build, type Metafile } from "esbuild";
import { buildExtension } from "./build-extension.ts";

const root = path.resolve(import.meta.dirname, "..");
const GITHUB = "https://github.com/CherukuriPavanKumar/Agent-Kavach";

// Some of these packages still use "require", which a JavaScript module doesn't have by itself.
const banner = 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);';

type Options = { out: string; port?: number; approvalMs?: number; passAskMs?: number };

export async function buildPackage({ out, ...forExtension }: Options): Promise<void> {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await buildExtension({ out: path.join(out, "extension"), ...forExtension });
  const options = { bundle: true, platform: "node", format: "esm", target: "node18", logLevel: "warning", metafile: true } as const;
  const server = await build({ ...options, entryPoints: [path.join(root, "server/main.ts")], outfile: path.join(out, "server.mjs"), banner: { js: banner } });
  const program = await build({
    ...options,
    entryPoints: [path.join(root, "setup/main.ts")],
    outfile: path.join(out, "kavach.mjs"),
    banner: { js: `#!/usr/bin/env node\n${banner}` },
  });
  await cp(path.join(root, "LICENSE"), path.join(out, "LICENSE"));
  await cp(path.join(root, "README.md"), path.join(out, "README.md"));
  await writeFile(path.join(out, "OTHER-LICENSES"), await otherLicences([server.metafile, program.metafile]));

  const { version, license } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  const about = {
    name: "agent-kavach",
    version,
    description: "A privacy layer between an AI agent and your browser.",
    keywords: ["mcp", "claude-code", "ai-agent", "privacy", "browser", "password"],
    license,
    homepage: `${GITHUB}#readme`,
    repository: { type: "git", url: `git+${GITHUB}.git` },
    bugs: `${GITHUB}/issues`,
    private: true, // so "npm publish" refuses. Everything else is ready for it
    type: "module",
    bin: { "agent-kavach": "kavach.mjs", kavach: "kavach.mjs" },
    engines: { node: ">=22" },
  };
  await writeFile(path.join(out, "package.json"), `${JSON.stringify(about, null, 2)}\n`);
}

/** The licences of all the packages that were bundled, which must come along. */
async function otherLicences(bundles: Metafile[]): Promise<string> {
  const inside = bundles.flatMap(({ inputs }) => Object.keys(inputs)).map((file) => /^.*node_modules\/(@[^/]+\/)?[^/]+/.exec(file)?.[0]);
  const folders = [...new Set(inside.filter((folder) => folder !== undefined))].sort();
  const texts = folders.map(async (folder) => {
    const file = (await readdir(folder)).find((name) => /^licen[cs]e/i.test(name));
    if (!file) throw new Error(`${folder} has no licence file`);
    return `${folder.split("node_modules/").at(-1)}\n\n${await readFile(path.join(folder, file), "utf8")}`;
  });
  return (await Promise.all(texts)).join("\n----\n\n");
}

// Run directly: npm run package
if (import.meta.main) {
  const out = path.join(root, "dist/package");
  await buildPackage({ out });
  console.log(`Built the package in ${out}`);
}
