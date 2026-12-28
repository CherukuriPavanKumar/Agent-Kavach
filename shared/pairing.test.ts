import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, hkdfSync, webcrypto } from "node:crypto";
import { agree, fingerprint, newHalf, newSecret, numberFor, seal, secretIn } from "./pairing.ts";

const server = await newHalf();
const extension = await newHalf();

test("both sides work out the same key and the same share of the number", async () => {
  const a = await agree(server, { server: server.half, extension: extension.half });
  const b = await agree(extension, { server: server.half, extension: extension.half });
  assert.deepEqual(a, b);
  assert.ok(Number.isInteger(a.share) && a.share >= 0 && a.share < 1_000_000);
  assert.equal(Buffer.from(a.key, "base64url").length, 32);
});

test("a program in between gets another key and another share on each side", async () => {
  const between = await newHalf();
  const a = await agree(server, { server: server.half, extension: between.half });
  const b = await agree(extension, { server: between.half, extension: extension.half });
  assert.notEqual(a.key, b.key);
  assert.notEqual(a.share, b.share); // can be equal once in a million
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

test("the typed number gives the secret, also around zero", () => {
  for (const [share, secret, number] of [[0, 7, "000 007"], [999_999, 1, "000 000"], [482_000, 913, "482 913"]] as const) {
    assert.equal(numberFor(share, secret), number);
    assert.equal(secretIn(number, share), secret);
    assert.equal(secretIn(` ${number.replace(" ", "")} `, share), secret);
  }
  for (const bad of ["", "12345", "1234567", "12a456", "-12345"]) assert.equal(secretIn(bad, 0), null);
});

test("a seal fits one side, one secret, one nonce and one pair of halves", async () => {
  const secret = newSecret();
  const good = await seal("server", secret, "a", "b");
  assert.equal(await seal("server", { ...secret }, "a", "b"), good);
  const others = [
    seal("extension", secret, "a", "b"),
    seal("server", { ...secret, digits: (secret.digits + 1) % 1_000_000 }, "a", "b"),
    seal("server", { ...secret, nonce: newSecret().nonce }, "a", "b"),
    seal("server", secret, "a", "c"),
  ];
  for (const other of await Promise.all(others)) assert.notEqual(other, good);
});

// Made again with Node's own separate functions, so a mistake in ours can't hide.
test("key and share use standard ECDH, HKDF and SHA-256", async () => {
  const theirs = await webcrypto.subtle.importKey(
    "raw", Buffer.from(extension.half, "base64url"), { name: "ECDH", namedCurve: "P-256" }, false, [],
  );
  const secret = await webcrypto.subtle.deriveBits({ name: "ECDH", public: theirs }, server.privateKey, 256);
  const salt = `${server.half}|${extension.half}`;
  const { key, share } = await agree(server, { server: server.half, extension: extension.half });
  assert.equal(key, Buffer.from(hkdfSync("sha256", new Uint8Array(secret), salt, "kavach pairing v2 key", 32)).toString("base64url"));
  const digits = Buffer.from(hkdfSync("sha256", new Uint8Array(secret), salt, "kavach pairing v2 share", 8)).readBigUInt64BE() % 1_000_000n;
  assert.equal(share, Number(digits));
  assert.equal(await fingerprint(server.half), createHash("sha256").update(`kavach pairing v2|${server.half}`).digest("base64url"));
});
