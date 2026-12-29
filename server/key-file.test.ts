import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isKeyPrivate, readKey, writeKey } from "./key-file.ts";

/** What Windows itself says about the folder and the key, to explain a failure. */
function whoMayUse(folder: string): string {
  if (process.platform !== "win32") return "The key isn't private";
  const tell = (name: string, ...words: string[]) => execFileSync(path.join(process.env.SystemRoot!, "System32", name), words, { encoding: "utf8" });
  return [tell("whoami.exe", "/user"), tell("icacls.exe", folder), tell("icacls.exe", path.join(folder, "pairing.key"))].join("\n");
}

test("the key is kept in a file only you can read", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "kavach key "));
  t.after(() => rm(base, { recursive: true }));
  const home = path.join(base, "kavach");
  process.env.KAVACH_HOME = home;

  assert.equal(await readKey(), null);
  await mkdir(home); // as others can read it at first
  await writeKey("first");
  await writeKey("second"); // pairing again replaces the key
  assert.equal(await readKey(), "second");
  assert.equal(await isKeyPrivate(), true, whoMayUse(home));

  if (process.platform === "win32") {
    // Windows has no modes. "icacls" lists who may use a file: one line, for one account.
    const list = execFileSync("icacls", [path.join(home, "pairing.key")], { encoding: "utf8" });
    assert.equal(list.match(/:\(/g)?.length, 1, list);
    execFileSync("icacls", [path.join(home, "pairing.key"), "/grant", "*S-1-1-0:R"]); // everyone
  } else {
    const mode = async (file: string) => (await stat(file)).mode & 0o777;
    assert.equal(await mode(home), 0o700);
    assert.equal(await mode(path.join(home, "pairing.key")), 0o600);
    execFileSync("chmod", ["644", path.join(home, "pairing.key")]);
  }
  assert.equal(await isKeyPrivate(), false);
});

test("if the new key can't be written, the old one stays", async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), "kavach key "));
  t.after(() => rm(home, { recursive: true }));
  process.env.KAVACH_HOME = home;
  await writeKey("old");
  await mkdir(path.join(home, "pairing.key.new", "in the way"), { recursive: true });
  await assert.rejects(writeKey("new"));
  assert.equal(await readKey(), "old");
});
