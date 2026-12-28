// These use the real "claude" command, with an empty folder in place of the user's own settings.
import { before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { addEntry, readEntry, removeEntry, sameEntry, foldersWithTheirOwn, type Claude, type ClaudeEntry } from "./claude.ts";
import { readJson } from "./edit-file.ts";
import { findPlaces } from "./places.ts";
import { findProgram } from "./programs.ts";

const real = findPlaces({ platform: process.platform, env: process.env, home: homedir() })!;
let file: string | null = null;
before(async () => {
  file = await findProgram("claude", real, process.env);
  if (process.env.KAVACH_TEST_ALL) assert.ok(file, "the workflow must install Claude Code");
});

async function claudeFor(t: TestContext): Promise<Claude | null> {
  if (!file) {
    t.skip("Claude Code isn't installed here");
    return null;
  }
  const home = await mkdtemp(path.join(tmpdir(), "kavach claude "));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { ...process.env, CLAUDE_CONFIG_DIR: home, DISABLE_AUTOUPDATER: "1" };
  return { file, env, places: findPlaces({ platform: process.platform, env, home })! };
}

const entry: ClaudeEntry = { type: "stdio", command: "node", args: [path.join(tmpdir(), "a folder", "server.mjs")] };

test("adds Kavach for all folders, and removes it again", async (t) => {
  const claude = await claudeFor(t);
  if (!claude) return;
  assert.equal(await readEntry(claude.places), null);
  await addEntry(claude, entry, null);
  assert.equal(sameEntry(await readEntry(claude.places), entry), true);
  await removeEntry(claude, null);
  assert.equal(await readEntry(claude.places), null);
});

test("replaces an older entry, and undo puts exactly that one back", async (t) => {
  const claude = await claudeFor(t);
  if (!claude) return;
  const old = { type: "stdio", command: "node", args: ["/home/jo/my kavach/server/main.ts"], env: { NAME: "a \"quoted\" & value" } };
  await writeFile(claude.places.claudeConfig, JSON.stringify({ theme: "dark", mcpServers: { kavach: old, other: entry } }));
  await addEntry(claude, entry, old);
  assert.equal(sameEntry(await readEntry(claude.places), entry), true);
  await removeEntry(claude, old);
  assert.deepEqual(await readEntry(claude.places), old);
  assert.deepEqual((await readJson(claude.places.claudeConfig) as { mcpServers: Record<string, unknown> }).mcpServers.other, entry);
});

test("the same entry is recognised, whatever else Claude Code writes in it", () => {
  assert.equal(sameEntry({ ...entry, env: {} }, entry), true);
  assert.equal(sameEntry({ command: "node", args: entry.args }, entry), true); // without a type it is stdio too
  assert.equal(sameEntry({ ...entry, args: ["other"] }, entry), false);
  assert.equal(sameEntry({ ...entry, env: { A: "1" } }, entry), false);
  assert.equal(sameEntry(null, entry), false);
});

test("a folder with a Kavach of its own is found, because that one wins there", async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), "kavach claude "));
  t.after(() => rm(home, { recursive: true }));
  const places = findPlaces({ platform: process.platform, env: { CLAUDE_CONFIG_DIR: home }, home })!;
  assert.deepEqual(await foldersWithTheirOwn(places), []);
  await writeFile(places.claudeConfig, JSON.stringify({ projects: { "/work/shop": { mcpServers: { kavach: entry } }, "/work/other": {} } }));
  assert.deepEqual(await foldersWithTheirOwn(places), ["/work/shop"]);
});
