// The file that people download: it needs no Git, no building and no other package.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildPackage } from "../scripts/build-package.ts";
import { VERSION } from "../shared/config.ts";
import { SETUP_COMMAND } from "../shared/start.ts";
import { findPlaces } from "./places.ts";
import { findProgram, run } from "./programs.ts";

const root = path.resolve(import.meta.dirname, "..");
const base = await mkdtemp(path.join(tmpdir(), "kavach package "));
const pack = path.join(base, "package");
const places = findPlaces({ platform: process.platform, env: process.env, home: base })!;
const env = { ...process.env, npm_config_cache: path.join(base, "npm"), npm_config_update_notifier: "false" }; // nothing of the user's own npm
const readAbout = async (folder: string) => JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"));

before(() => buildPackage({ out: pack }));
after(() => rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

test("every place says the same version", async () => {
  const manifest = JSON.parse(await readFile(path.join(root, "extension", "manifest.json"), "utf8"));
  const lock = JSON.parse(await readFile(path.join(root, "package-lock.json"), "utf8"));
  assert.deepEqual([(await readAbout(root)).version, manifest.version, lock.version, lock.packages[""].version], Array(4).fill(VERSION));
});

test("the README has the command for this version", async () => {
  assert.ok((await readFile(path.join(root, "README.md"), "utf8")).includes(SETUP_COMMAND));
});

test("the package is ready for npm, but can't be published by accident", async () => {
  const about = await readAbout(pack);
  assert.equal(about.private, true);
  assert.equal(about.dependencies, undefined);
  assert.equal(about.engines.node, ">=22");
  for (const field of ["description", "license", "repository", "homepage", "bugs", "keywords"]) assert.ok(about[field], field);
  const files = await readdir(pack, { recursive: true });
  assert.deepEqual(files.filter((file) => /\.ts$|node_modules/.test(file)), []);
});

test("the one command gets the file from a web address and starts it", async () => {
  const npm = (await findProgram("npm", places, process.env))!;
  const npx = (await findProgram("npx", places, process.env))!;
  const packed = await run(npm, ["pack", pack, "--pack-destination", base], places.system, { env });
  assert.equal(packed.code, 0, packed.output);
  const name = `agent-kavach-${VERSION}.tgz`;
  const file = await readFile(path.join(base, name));
  const releases = createServer((_request, response) => response.end(file)).listen(0, "127.0.0.1");
  await once(releases, "listening");
  try {
    const words = SETUP_COMMAND.split(" ").slice(1, -1); // without "npx" and "setup", which needs a person
    assert.ok(words.at(-1)!.endsWith(name));
    words[words.length - 1] = `http://127.0.0.1:${(releases.address() as AddressInfo).port}/${name}`;
    const { code, output } = await run(npx, [...words, "help"], places.system, { env, timeoutMs: 60_000 });
    assert.equal(code, 0, output);
    assert.match(output, /doctor/);
  } finally {
    releases.close();
  }
});
