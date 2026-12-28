// One-time codes, as an authenticator app makes them (TOTP, RFC 6238): a number made from a secret key and the time.
import { z } from "zod";

export const CodeKey = z.strictObject({
  secret: z.string().regex(/^[A-Z2-7]{16,}$/), // in base32: letters and the digits 2 to 7
  digits: z.union([z.literal(6), z.literal(8)]),
  period: z.int().min(15).max(300), // how many seconds a code lasts
  hash: z.enum(["SHA-1", "SHA-256", "SHA-512"]),
});
export type CodeKey = z.infer<typeof CodeKey>;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Reads a setup key: the letters a site shows, with or without spaces, or the address behind its QR code. Null if it isn't one. */
export function parseCodeKey(text: string): CodeKey | null {
  const url = /^\s*otpauth:/i.test(text) ? URL.parse(text.trim()) : null;
  if (url && url.host !== "totp" && !url.pathname.startsWith("//totp/")) return null;
  const given = (name: string, usual: string) => url?.searchParams.get(name) ?? usual;
  const read = CodeKey.safeParse({
    secret: given("secret", url ? "" : text).replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase(),
    digits: Number(given("digits", "6")),
    period: Number(given("period", "30")),
    hash: given("algorithm", "SHA1").toUpperCase().replace(/^SHA-?/, "SHA-"),
  });
  return read.success ? read.data : null;
}

/** Which period a time is in, counted from 1970. A code stays the same during one period. */
export function periodAt({ period }: CodeKey, time: number): number {
  return Math.floor(time / 1000 / period);
}

/** The code for one period. */
export async function codeAt({ secret, digits, hash }: CodeKey, period: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", bytesOf(secret), { name: "HMAC", hash }, false, ["sign"]);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(period));
  const mac = new DataView(await crypto.subtle.sign("HMAC", key, counter.buffer));
  const start = mac.getUint8(mac.byteLength - 1) & 0xf; // the last half byte says where to look
  const number = mac.getUint32(start) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, "0");
}

function bytesOf(base32: string): Uint8Array<ArrayBuffer> {
  const bits = Array.from(base32, (letter) => LETTERS.indexOf(letter).toString(2).padStart(5, "0")).join("");
  return Uint8Array.from(bits.match(/.{8}/g) ?? [], (byte) => parseInt(byte, 2)); // bits left over at the end don't count
}
