// The vault's encryption, all done by the browser's own Web Crypto.
//
// PBKDF2 turns the passphrase into a key, slowly on purpose, so guessing passphrases is slow too.
// AES-GCM encrypts with that key. Opening fails if the key is wrong or anything was changed.
import { fromBase64Url, toBase64Url, utf8 } from "../../shared/bytes.ts";

export type Sealed = { iv: string; data: string };

const AES = { name: "AES-GCM", length: 256 };

/** Makes the vault's key. The same passphrase, salt and rounds always give the same key. */
export async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, rounds: number): Promise<CryptoKey> {
  // Some letters can be stored in two ways. NFKC picks one, so any keyboard gives the same key.
  const typed = await crypto.subtle.importKey("raw", utf8(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  const extractable = true; // so that exportKey can read it
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds },
    typed,
    AES,
    extractable,
    ["encrypt", "decrypt"],
  );
}

/** Encrypts a value. The slot is its place in the vault, and it can only be opened as that slot. */
export async function seal(key: CryptoKey, slot: string, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // AES-GCM needs a new one every time
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8(slot) },
    key,
    utf8(JSON.stringify(value)),
  );
  return { iv: toBase64Url(iv), data: toBase64Url(new Uint8Array(data)) };
}

/** Decrypts a value. Fails if the key or slot is wrong, or if the data was changed. */
export async function open(key: CryptoKey, slot: string, sealed: Sealed): Promise<unknown> {
  const iv = fromBase64Url(sealed.iv);
  const data = fromBase64Url(sealed.data);
  if (!iv || !data) throw new Error("The vault is damaged.");
  const opened = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: utf8(slot) }, key, data);
  return JSON.parse(new TextDecoder().decode(opened));
}

/** Writes the key as text, because Chrome's storage can't hold a CryptoKey. */
export async function exportKey(key: CryptoKey): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", key)));
}

export async function importKey(text: string): Promise<CryptoKey> {
  const bytes = fromBase64Url(text);
  if (!bytes) throw new Error("The vault key is damaged.");
  return crypto.subtle.importKey("raw", bytes, AES, false, ["encrypt", "decrypt"]);
}
