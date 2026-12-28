// Makes fingerprints: a number made from a text and a secret key, which can't be turned back into the text.
// With the same key, the same text always gives the same fingerprint. The method is called HMAC.
import { fromBase64Url, toBase64Url } from "../../shared/bytes.ts";

export function newKey(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function fingerprinter(key: string): Promise<(text: string) => Promise<Uint8Array>> {
  const usable = await crypto.subtle.importKey("raw", fromBase64Url(key)!, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return async (text) => new Uint8Array(await crypto.subtle.sign("HMAC", usable, new TextEncoder().encode(text)));
}
