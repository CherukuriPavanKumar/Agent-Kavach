// How the server and the extension prove who they are to each other.
//
// Pairing, once:      both sides turn the one-time code into the same secret key.
// Every connection:   each side sends a fresh random number (a "nonce"), then a proof made from the
//                     key and both nonces. Only someone with the key can make the proof, and
//                     fresh nonces mean an old proof is useless. The key itself is never sent.
//
// Uses only Web Crypto, which works the same in Node and in Chrome.

export type Role = "server" | "extension";

const CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O or U: too easy to misread
const CODE_LENGTH = 26; // 5 random bits each, so 130 bits: far too many to guess

/** A new one-time pairing code, such as "7K2M-Q9XT-...". */
export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  const letters = Array.from(bytes, (byte) => CODE_LETTERS[byte % 32]).join("");
  return letters.match(/.{1,4}/g)!.join("-");
}

/** A random number used for one connection only. */
export function newNonce(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** Turns a pairing code into the shared key. Both sides get the same key from the same code. */
export async function keyFromCode(code: string, serverNonce: string, extensionNonce: string): Promise<string> {
  const codeKey = await crypto.subtle.importKey("raw", utf8(cleanCode(code)), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: utf8(`${serverNonce}|${extensionNonce}`),
      info: utf8("kavach pairing v1"),
    },
    codeKey,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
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

/** Forgives small letters, spaces, dashes, and letters typed in place of similar digits. */
function cleanCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replaceAll("O", "0")
    .replace(/[IL]/g, "1");
}

function utf8(text: string) {
  return new TextEncoder().encode(text);
}

// base64url is a way to write bytes as plain letters and digits.
function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(text: string) {
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (letter) => letter.charCodeAt(0));
  } catch {
    return null;
  }
}
