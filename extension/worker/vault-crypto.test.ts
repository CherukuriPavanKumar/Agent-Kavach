import { test } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, pbkdf2Sync } from "node:crypto";
import { deriveKey, exportKey, open, seal } from "./vault-crypto.ts";

const salt = new Uint8Array(16).fill(7);
const ROUNDS = 600_000; // written out here, so changing the fixed value by accident fails a test

test("the vault really uses PBKDF2 with 600,000 rounds and AES-256-GCM", async () => {
  // Node's own crypto must reach the same key, and open what we sealed with it.
  const key = await deriveKey("maple-tiger-ocean", salt, ROUNDS);
  const expected = pbkdf2Sync("maple-tiger-ocean", salt, ROUNDS, 32, "sha256");
  assert.equal(await exportKey(key), expected.toString("base64url"));

  const sealed = await seal(key, "index", { hello: "there" });
  const data = Buffer.from(sealed.data, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", expected, Buffer.from(sealed.iv, "base64url"));
  cipher.setAAD(Buffer.from("index"));
  cipher.setAuthTag(data.subarray(-16)); // Web Crypto puts the tag at the end
  const text = Buffer.concat([cipher.update(data.subarray(0, -16)), cipher.final()]).toString();
  assert.deepEqual(JSON.parse(text), { hello: "there" });
});

test("sealing the same value twice looks different each time", async () => {
  const key = await deriveKey("maple-tiger-ocean", salt, 1); // one round, as the speed doesn't matter here
  const [one, two] = [await seal(key, "index", "same"), await seal(key, "index", "same")];
  assert.notEqual(one.iv, two.iv); // reusing an IV would break AES-GCM
  assert.notEqual(one.data, two.data);
});

test("a sealed value opens only with its own key and slot, unchanged", async () => {
  const key = await deriveKey("maple-tiger-ocean", salt, 1);
  const sealed = await seal(key, "login:1", "secret");
  assert.equal(await open(key, "login:1", sealed), "secret");
  await assert.rejects(open(key, "login:2", sealed));
  await assert.rejects(open(await deriveKey("maple-tiger-oceans", salt, 1), "login:1", sealed));
  const changed = sealed.data.startsWith("A") ? `B${sealed.data.slice(1)}` : `A${sealed.data.slice(1)}`;
  await assert.rejects(open(key, "login:1", { ...sealed, data: changed }));
});

test("the same letters typed on another keyboard give the same key", async () => {
  const composed = await deriveKey("caf\u00e9-tiger-ocean", salt, 1); // é as one character
  const combined = await deriveKey("cafe\u0301-tiger-ocean", salt, 1); // e, then an accent
  assert.equal(await exportKey(composed), await exportKey(combined));
});
