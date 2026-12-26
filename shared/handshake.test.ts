import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, hkdfSync } from "node:crypto";
import { checkProof, keyFromCode, newCode, newNonce, prove } from "./handshake.ts";

const code = newCode();
const a = newNonce(); // the server's nonce
const b = newNonce(); // the extension's nonce
const key = await keyFromCode(code, a, b);
const otherKey = await keyFromCode(newCode(), a, b);

test("a code is long, random and easy to type", () => {
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/); // no I, L, O or U
  assert.notEqual(newCode(), newCode());
});

test("the same code gives both sides the same key", async () => {
  assert.equal(key, await keyFromCode(code, a, b));
  assert.equal(key, await keyFromCode(code.toLowerCase().replaceAll("-", ""), a, b));
  assert.equal(key, await keyFromCode(` ${code.replaceAll("-", " ")} `, a, b));
});

test("letters that look like digits are read as those digits", async () => {
  assert.equal(await keyFromCode("O0I1L", a, b), await keyFromCode("00111", a, b));
});

test("another code or nonce gives another key", async () => {
  assert.notEqual(key, otherKey);
  assert.notEqual(key, await keyFromCode(code, newNonce(), b));
  assert.notEqual(key, await keyFromCode(code, a, newNonce()));
});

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
test("key and proof use standard HKDF and HMAC", async () => {
  const codeText = code.replaceAll("-", "");
  const expectedKey = Buffer.from(hkdfSync("sha256", codeText, `${a}|${b}`, "kavach pairing v1", 32));
  assert.equal(key, expectedKey.toString("base64url"));

  const expectedProof = createHmac("sha256", expectedKey).update(`kavach v1|extension|${a}|${b}`);
  assert.equal(await prove(key, "extension", a, b), expectedProof.digest("base64url"));
});
