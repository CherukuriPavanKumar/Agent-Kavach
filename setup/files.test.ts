import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { backUp, readJson, writeJson } from "./edit-file.ts";
import { copyFiles } from "./copy-files.ts";
import { emptyRecord, readRecord, writeRecord } from "./record.ts";

async function folder(t: TestContext) {
  const made = await mkdtemp(path.join(tmpdir(), "kavach files "));
  t.after(() => rm(made, { recursive: true }));
  return made;
}

test("a JSON file is changed in place, with its indentation, and with a backup beside it", async (t) => {
  const file = path.join(await folder(t), "settings.json");
  const original = '{\n    "theme": "dark"\n}\n';
  await writeFile(file, original, { mode: 0o600 });
  const read = await readJson(file);
  assert.deepEqual(read, { theme: "dark" });
  const backup = await backUp(file, new Date("2026-12-28T10:20:30Z"));
  await writeJson(file, { theme: "dark", more: true });
  assert.equal(await readFile(file, "utf8"), '{\n    "theme": "dark",\n    "more": true\n}\n');
  assert.equal(path.basename(backup!), "settings.json.before-kavach-2026-12-28T10-20-30");
  assert.equal(await readFile(backup!, "utf8"), original);
  if (process.platform !== "win32") for (const one of [file, backup!]) assert.equal((await stat(one)).mode & 0o777, 0o600);
  const again = await backUp(file, new Date("2026-12-28T10:20:30Z")); // in the same second
  assert.notEqual(again, backup);
  assert.equal(await readFile(backup!, "utf8"), original);
});

test("a file that isn't there yet is made, and has no backup", async (t) => {
  const file = path.join(await folder(t), "new", "settings.json");
  assert.equal(await readJson(file), null);
  assert.equal(await backUp(file, new Date()), null);
  await writeJson(file, { a: 1 });
  assert.deepEqual(await readJson(file), { a: 1 });
});

test("a damaged file is refused and stays as it is", async (t) => {
  const file = path.join(await folder(t), "settings.json");
  for (const bad of ['{ "theme": "dark", }', "// a comment\n{}", ""]) {
    await writeFile(file, bad);
    await assert.rejects(readJson(file), /isn't valid JSON/);
    assert.equal(await readFile(file, "utf8"), bad);
  }
});

test("a link to a file stays a link", { skip: process.platform === "win32" && "links need extra rights there" }, async (t) => {
  const base = await folder(t);
  await writeFile(path.join(base, "real.json"), "{}");
  await symlink(path.join(base, "real.json"), path.join(base, "settings.json"));
  await writeJson(path.join(base, "settings.json"), { a: 1 });
  assert.equal((await lstat(path.join(base, "settings.json"))).isSymbolicLink(), true);
  assert.deepEqual(await readJson(path.join(base, "real.json")), { a: 1 });
});

test("a link to a file that is gone is refused", { skip: process.platform === "win32" && "links need extra rights there" }, async (t) => {
  const file = path.join(await folder(t), "settings.json");
  await symlink("gone.json", file);
  await assert.rejects(readJson(file), /is a link/);
  await assert.rejects(writeJson(file, {}), /is a link/);
  assert.equal((await lstat(file)).isSymbolicLink(), true);
});

test("what an interrupted setup left behind doesn't open the file to others", { skip: process.platform === "win32" && "Windows has no modes" }, async (t) => {
  const file = path.join(await folder(t), "settings.json");
  await writeFile(file, "{}", { mode: 0o600 });
  await writeFile(`${file}.kavach-new`, "half", { mode: 0o644 });
  await writeJson(file, { a: 1 });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test("files are copied, old ones of ours removed, and others left alone", async (t) => {
  const base = await folder(t);
  const from = path.join(base, "package");
  const to = path.join(base, "Kavach");
  await mkdir(path.join(from, "extension", "worker"), { recursive: true });
  await writeFile(path.join(from, "server.mjs"), "one");
  await writeFile(path.join(from, "extension", "worker", "main.js"), "worker");
  await writeFile(path.join(from, "README.md"), "not needed");

  const first = await copyFiles(from, to, []);
  assert.deepEqual(first, { files: ["extension/worker/main.js", "server.mjs"], changed: ["extension/worker/main.js", "server.mjs"] });
  assert.deepEqual((await copyFiles(from, to, first.files)).changed, []); // nothing to do the second time

  await writeFile(path.join(to, "notes.txt"), "the user's own");
  await rm(path.join(from, "extension", "worker"), { recursive: true });
  await writeFile(path.join(from, "extension", "new.js"), "new");
  assert.deepEqual((await copyFiles(from, to, first.files)).changed, ["extension/new.js", "extension/worker/main.js"]);
  assert.deepEqual((await readdir(to)).sort(), ["extension", "notes.txt", "server.mjs"]);
  await assert.rejects(stat(path.join(to, "extension", "worker", "main.js")));
});

test("the program can run from the folder it installs to", async (t) => {
  const to = await folder(t);
  await writeFile(path.join(to, "server.mjs"), "one");
  assert.deepEqual(await copyFiles(to, to, ["server.mjs"]), { files: ["server.mjs"], changed: [] });
  assert.equal(await readFile(path.join(to, "server.mjs"), "utf8"), "one");
});

test("the record of what setup added", async (t) => {
  const kavach = path.join(await folder(t), "Kavach");
  assert.equal(await readRecord(kavach), null);
  const record = { ...emptyRecord("/home/jo/.claude/settings.json"), files: ["server.mjs"] };
  await writeRecord(kavach, record);
  assert.deepEqual(await readRecord(kavach), record);
  await writeFile(path.join(kavach, "setup.json"), '{ "version": 9 }');
  await assert.rejects(readRecord(kavach), /setup\.json/);
  for (const file of ["../secret", "/etc/passwd", "extension/../../secret", "C:\\secret"]) { // undo would delete these
    await writeRecord(kavach, { ...record, files: [file] });
    await assert.rejects(readRecord(kavach), /setup\.json/, file);
  }
});
