import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { checkProof, newNonce, prove } from "./handshake.ts";

const a = newNonce(); // the server's nonce
const b = newNonce(); // the extension's nonce
const key = newNonce(); // a key is 32 random bytes, the same as a nonce
const otherKey = newNonce();

test("a proof fails for another role, key or nonce", async () => {
  const proof = await prove(key, "server", a, b);
  assert.equal(await checkProof(proof, key, "server", a, b), true);
  assert.equal(await checkProof(proof, key, "extension", a, b), false); // can't be echoed back
  assert.equal(await checkProof(proof, otherKey, "server", a, b), false);
  assert.equal(await checkProof(proof, key, "server", a, newNonce()), false);
  assert.equal(await checkProof(proof, key, "server", newNonce(), b), false);
});

test("a damaged proof is refused without an error", async () => {
  for (const bad of ["", "abc", "not base64 !!", "é"]) {
    assert.equal(await checkProof(bad, key, "server", a, b), false, bad);
  }
});

// Compared with Node's own separate implementation, so a mistake in ours can't hide.
test("a proof uses standard HMAC", async () => {
  const expected = createHmac("sha256", Buffer.from(key, "base64url")).update(`kavach v1|extension|${a}|${b}`);
  assert.equal(await prove(key, "extension", a, b), expected.digest("base64url"));
});
