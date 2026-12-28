import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, hkdfSync, webcrypto } from "node:crypto";
import { agree, fingerprint, newHalf } from "./pairing.ts";

const server = await newHalf();
const extension = await newHalf();

test("both sides work out the same key and the same number", async () => {
  const a = await agree(server, { server: server.half, extension: extension.half });
  const b = await agree(extension, { server: server.half, extension: extension.half });
  assert.deepEqual(a, b);
  assert.match(a.number, /^\d{3} \d{3}$/);
  assert.equal(Buffer.from(a.key, "base64url").length, 32);
});

test("a program in between gets another key and another number on each side", async () => {
  const between = await newHalf();
  const a = await agree(server, { server: server.half, extension: between.half });
  const b = await agree(extension, { server: between.half, extension: extension.half });
  assert.notEqual(a.key, b.key);
  assert.notEqual(a.number, b.number); // can be equal once in a million
});

test("every pairing gives a new key", async () => {
  const again = await newHalf();
  const a = await agree(server, { server: server.half, extension: extension.half });
  const b = await agree(server, { server: server.half, extension: again.half });
  assert.notEqual(a.key, b.key);
});

test("the fingerprint belongs to one half only", async () => {
  assert.equal(await fingerprint(server.half), await fingerprint(server.half));
  assert.notEqual(await fingerprint(server.half), await fingerprint(extension.half));
});

test("a damaged half is an error, never a key", async () => {
  for (const bad of ["", "abc", "not base64 !!", server.half.slice(4)]) {
    await assert.rejects(agree(server, { server: server.half, extension: bad }), `accepted ${bad}`);
  }
});

// Made again with Node's own separate functions, so a mistake in ours can't hide.
test("key and number use standard ECDH, HKDF and SHA-256", async () => {
  const theirs = await webcrypto.subtle.importKey(
    "raw", Buffer.from(extension.half, "base64url"), { name: "ECDH", namedCurve: "P-256" }, false, [],
  );
  const secret = await webcrypto.subtle.deriveBits({ name: "ECDH", public: theirs }, server.privateKey, 256);
  const salt = `${server.half}|${extension.half}`;
  const { key, number } = await agree(server, { server: server.half, extension: extension.half });
  assert.equal(key, Buffer.from(hkdfSync("sha256", new Uint8Array(secret), salt, "kavach pairing v2 key", 32)).toString("base64url"));
  const digits = Buffer.from(hkdfSync("sha256", new Uint8Array(secret), salt, "kavach pairing v2 number", 8)).readBigUInt64BE() % 1_000_000n;
  assert.equal(number.replace(" ", ""), String(digits).padStart(6, "0"));
  assert.equal(await fingerprint(server.half), createHash("sha256").update(`kavach pairing v2|${server.half}`).digest("base64url"));
});
