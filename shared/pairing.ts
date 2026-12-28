// How the server and the extension agree on a secret key the first time, without sending it.
//
// Each side makes a one-time key pair and sends the public half. From its own private half and the
// other's public half, each works out the same secret ("Diffie-Hellman"). The secret is never sent.
//
// A program in between would share a different secret with each side, and a program may also pretend to
// be one of them. So the user types 6 digits from the terminal into Kavach's panel. The number is the sum
// of two parts:
//   - the "share", which both sides work out from the keys. With a program in between, theirs differ.
//   - the server's own random digits, which nobody can know who hasn't read the terminal.
// From the typed number, the extension takes its share away. What is left must be the server's digits.
//
// The order leaves nobody a second guess:
//   1. The server promises its half and its digits, by sending a fingerprint and a seal of them.
//   2. The extension sends its half. Only then the server shows its own. So nobody can try many halves
//      until the digits fit.
//   3. The extension seals the digits it got from the typed number. Only then the server opens its seal,
//      and the extension checks it.
//   4. Only then the extension opens its own, and the server checks that. Only then is the key saved.
//
// Uses only Web Crypto, which works the same in Node and in Chrome.
import { fromBase64Url, toBase64Url, utf8 } from "./bytes.ts";
import { newNonce, type Role } from "./handshake.ts";

const NUMBERS = 1_000_000;
const CURVE = { name: "ECDH", namedCurve: "P-256" };

export type Half = { half: string; privateKey: CryptoKey };
type Halves = { server: string; extension: string };

/** Digits, with a nonce that keeps anybody from finding them by trying all million against the seal. */
export type Secret = { digits: number; nonce: string };

/** A new one-time key pair. "half" is the public part, to send. */
export async function newHalf(): Promise<Half> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  return { half: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), privateKey: pair.privateKey };
}

/** Says which half will follow, without showing it. */
export async function fingerprint(half: string): Promise<string> {
  return hash(`kavach pairing v2|${half}`);
}

export function newSecret(): Secret {
  return { digits: Number(crypto.getRandomValues(new BigUint64Array(1))[0]! % BigInt(NUMBERS)), nonce: newNonce() };
}

/** Promises digits without showing them. The server doesn't know the extension's half yet when it makes its own. */
export async function seal(role: Role, { digits, nonce }: Secret, serverHalf: string, extensionHalf = ""): Promise<string> {
  return hash(`kavach pairing v2 seal|${role}|${serverHalf}|${extensionHalf}|${digits}|${nonce}`);
}

async function hash(text: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(text))));
}

/** The number for the terminal, such as "482 913". */
export function numberFor(share: number, digits: number): string {
  const number = String((share + digits) % NUMBERS).padStart(6, "0");
  return `${number.slice(0, 3)} ${number.slice(3)}`;
}

/** The server's digits, from the number that the user typed. Null if it isn't 6 digits. */
export function secretIn(typed: string, share: number): number | null {
  const number = typed.replace(/\s/g, "");
  return /^\d{6}$/.test(number) ? (Number(number) - share + NUMBERS) % NUMBERS : null;
}

/** The shared key, and this side's share of the number. Fails if a half is damaged. */
export async function agree(mine: Half, halves: Halves): Promise<{ key: string; share: number }> {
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
  const share = Number(new DataView(await derive("share", 64)).getBigUint64(0) % BigInt(NUMBERS));
  return { key: toBase64Url(new Uint8Array(await derive("key", 256))), share };
}
