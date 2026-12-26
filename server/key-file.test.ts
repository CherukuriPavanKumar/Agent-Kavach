import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readKey, writeKey } from "./key-file.ts";

test("the key is kept in a file only you can read", async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), "kavach-key-"));
  t.after(() => rm(base, { recursive: true }));
  const home = path.join(base, "kavach");
  process.env.KAVACH_HOME = home;

  assert.equal(await readKey(), null);
  await writeKey("first");
  await writeKey("second"); // pairing again replaces the key
  assert.equal(await readKey(), "second");

  const mode = async (file: string) => (await stat(file)).mode & 0o777;
  assert.equal(await mode(home), 0o700);
  assert.equal(await mode(path.join(home, "pairing.key")), 0o600);
});
