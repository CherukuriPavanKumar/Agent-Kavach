import { test } from "node:test";
import assert from "node:assert/strict";
import { codeAt, parseCodeKey, periodAt, type CodeKey } from "./totp.ts";

/** Base32, as an authenticator app's setup key is written. */
function base32(text: string): string {
  const bits = Array.from(text, (one) => one.charCodeAt(0).toString(2).padStart(8, "0")).join("");
  return bits.match(/.{1,5}/g)!.map((five) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(five.padEnd(5, "0"), 2)]).join("");
}

// The keys, times and codes are the ones in RFC 6238, appendix B.
const digits = "1234567890".repeat(7);
const keyFor = (hash: CodeKey["hash"], length: number): CodeKey => ({ secret: base32(digits.slice(0, length)), digits: 8, period: 30, hash });
const keys = [keyFor("SHA-1", 20), keyFor("SHA-256", 32), keyFor("SHA-512", 64)];
const expected: [number, string, string, string][] = [
  [59, "94287082", "46119246", "90693936"],
  [1111111109, "07081804", "68084774", "25091201"],
  [1111111111, "14050471", "67062674", "99943326"],
  [1234567890, "89005924", "91819424", "93441116"],
  [2000000000, "69279037", "90698825", "38618901"],
  [20000000000, "65353130", "77737706", "47863826"],
];

test("gives the codes of RFC 6238, for all three hashes", async () => {
  for (const [seconds, ...codes] of expected) {
    for (const [i, key] of keys.entries()) assert.equal(await codeAt(key, periodAt(key, seconds * 1000)), codes[i], `${seconds} ${key.hash}`);
  }
  assert.equal(await codeAt({ ...keys[0]!, digits: 6 }, 1), "287082"); // the last six digits of the same number
});

test("reads a setup key as people get it", () => {
  const plain = { secret: "JBSWY3DPEHPK3PXP", digits: 6, period: 30, hash: "SHA-1" };
  for (const text of ["JBSWY3DPEHPK3PXP", " jbsw y3dp ehpk 3pxp ", "JBSW-Y3DP-EHPK-3PXP", "otpauth://totp/Shop:priya?secret=JBSWY3DPEHPK3PXP&issuer=Shop"]) {
    assert.deepEqual(parseCodeKey(text), plain, text);
  }
  assert.deepEqual(parseCodeKey("otpauth://totp/Shop?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&period=60"), {
    secret: "JBSWY3DPEHPK3PXP", digits: 8, period: 60, hash: "SHA-256",
  });
});

test("refuses what isn't a setup key", () => {
  const bad = [
    "", "123456", "JBSWY3DP", "JBSWY3DPEHPK3PX1", "https://shop.example/?secret=JBSWY3DPEHPK3PXP",
    "otpauth://hotp/Shop?secret=JBSWY3DPEHPK3PXP&counter=1", "otpauth://totp/Shop", "otpauth://totp/Shop?secret=JBSWY3DPEHPK3PXP&digits=7",
    "otpauth://totp/Shop?secret=JBSWY3DPEHPK3PXP&period=0", "otpauth://totp/Shop?secret=JBSWY3DPEHPK3PXP&algorithm=MD5",
  ];
  for (const text of bad) assert.equal(parseCodeKey(text), null, text);
});
