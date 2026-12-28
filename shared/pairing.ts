// How the server and the extension agree on a secret key the first time, without a code to type.
//
// Each side makes a one-time key pair and sends the public half. From its own private half and the
// other's public half, each works out the same secret ("Diffie-Hellman"). The secret is never sent.
//
// A program in between would share a different secret with each side. So both sides also make 6 digits
// from the secret, and the user compares them. The server first sends only a fingerprint of its half,
// so that nobody can look for a half that gives the right digits after seeing the others.
//
// Uses only Web Crypto, which works the same in Node and in Chrome.
import { fromBase64Url, toBase64Url, utf8 } from "./bytes.ts";

const CURVE = { name: "ECDH", namedCurve: "P-256" };

export type Half = { half: string; privateKey: CryptoKey };
type Halves = { server: string; extension: string };

/** A new one-time key pair. "half" is the public part, to send. */
export async function newHalf(): Promise<Half> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  return { half: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), privateKey: pair.privateKey };
}

/** Says which half will follow, without showing it. */
export async function fingerprint(half: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(`kavach pairing v2|${half}`))));
}

/** The shared key, and the number that the user compares. Fails if a half is damaged. */
export async function agree(mine: Half, halves: Halves): Promise<{ key: string; number: string }> {
  const theirs = fromBase64Url(mine.half === halves.server ? halves.extension : halves.server);
  if (!theirs) throw new Error("The other half is damaged");
  const publicKey = await crypto.subtle.importKey("raw", theirs, CURVE, false, []);
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, mine.privateKey, 256);

  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const derive = (purpose: string, bits: number) =>
    crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: utf8(`${halves.server}|${halves.extension}`), info: utf8(`kavach pairing v2 ${purpose}`) },
      base,
      bits,
    );
  const digits = String(new DataView(await derive("number", 64)).getBigUint64(0) % 1_000_000n).padStart(6, "0");
  return { key: toBase64Url(new Uint8Array(await derive("key", 256))), number: `${digits.slice(0, 3)} ${digits.slice(3)}` };
}
