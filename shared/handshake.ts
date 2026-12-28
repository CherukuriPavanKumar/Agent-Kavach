// How the server and the extension prove who they are to each other.
//
// They got the same secret key when the user paired them (see pairing.ts). On every connection each
// side sends a fresh random number (a "nonce"), then a proof made from the key and both nonces. Only
// someone with the key can make the proof, and fresh nonces mean an old proof is useless. The key
// itself is never sent.
//
// Uses only Web Crypto, which works the same in Node and in Chrome.

import { fromBase64Url, toBase64Url, utf8 } from "./bytes.ts";

export type Role = "server" | "extension";

/** A random number used for one connection only. */
export function newNonce(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** Makes this side's proof that it has the key. */
export async function prove(
  key: string,
  role: Role,
  serverNonce: string,
  extensionNonce: string,
): Promise<string> {
  const proof = await crypto.subtle.sign("HMAC", await hmacKey(key), proofText(role, serverNonce, extensionNonce));
  return toBase64Url(new Uint8Array(proof));
}

/** Checks the other side's proof. A damaged proof is simply wrong, not an error. */
export async function checkProof(
  proof: string,
  key: string,
  role: Role,
  serverNonce: string,
  extensionNonce: string,
): Promise<boolean> {
  const bytes = fromBase64Url(proof);
  if (!bytes) return false;
  // "verify" compares in constant time, so timing gives nothing away.
  return crypto.subtle.verify("HMAC", await hmacKey(key), bytes, proofText(role, serverNonce, extensionNonce));
}

// The role is part of the text, so one side's proof can't be sent back to it as the other's.
function proofText(role: Role, serverNonce: string, extensionNonce: string) {
  return utf8(`kavach v1|${role}|${serverNonce}|${extensionNonce}`);
}

function hmacKey(key: string): Promise<CryptoKey> {
  const bytes = fromBase64Url(key);
  if (!bytes) throw new Error("The pairing key is damaged");
  return crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
