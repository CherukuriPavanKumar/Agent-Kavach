// Backup: the vault as a file that you can keep somewhere else.
// The file is the vault exactly as it is saved, so it is already encrypted, and opens with the same passphrase.
import { z } from "zod";
import { fromBase64Url } from "../../shared/bytes.ts";
import { KDF_ROUNDS, MAX_BACKUP_SIZE } from "../../shared/config.ts";
import { CodeKey } from "./totp.ts";
import { deriveKey, open } from "./vault-crypto.ts";
import { loginSlot, type DetailBook, type LoginInfo, type LoginSecrets, type Vault, type VaultFile } from "./vault.ts";

const text = z.string();
const Sealed = z.strictObject({ iv: text, data: text });
const VaultFile: z.ZodType<VaultFile> = z.strictObject({
  version: z.literal(1),
  kdf: z.strictObject({
    name: z.literal("PBKDF2"),
    hash: z.literal("SHA-256"),
    rounds: z.int().min(KDF_ROUNDS).max(10_000_000), // more would keep the computer busy for minutes
    salt: text.refine((salt) => (fromBase64Url(salt)?.length ?? 0) >= 16),
  }),
  index: Sealed,
  logins: z.record(text, Sealed),
  details: Sealed,
});

// What must be inside, once it is opened.
const Index: z.ZodType<LoginInfo[]> = z.array(
  z.strictObject({ id: text, name: text, sites: z.array(text), codeDigits: CodeKey.shape.digits.optional() }),
);
const Secrets: z.ZodType<LoginSecrets> = z.strictObject({ username: text, password: text, code: CodeKey.optional() });
const Kind = z.enum(["NAME", "EMAIL", "PHONE", "ADDRESS", "OTHER"]);
const Details: z.ZodType<DetailBook> = z.strictObject({
  list: z.array(z.strictObject({ label: text, kind: Kind, values: z.array(text).min(1) })),
  last: z.partialRecord(Kind, z.int()),
});

export async function exportVault(vault: Vault): Promise<string> {
  const file = await vault.file();
  if (!file) throw new Error("There is no vault to back up.");
  return JSON.stringify(file);
}

/** Puts the vault in the file in place, locked. If anything is wrong, or it may not replace one, nothing changes. */
export async function importVault(
  backup: string, passphrase: string, vault: Vault, mayReplace: boolean,
): Promise<"ok" | "bad_file" | "wrong_passphrase"> {
  const file = readBackup(backup);
  if (!file) return "bad_file";
  const key = await deriveKey(passphrase, fromBase64Url(file.kdf.salt)!, file.kdf.rounds);

  const openAs = async <T>(slot: string, sealed: { iv: string; data: string }, shape: z.ZodType<T>) =>
    shape.parse(await open(key, slot, sealed));
  const ids = Object.keys(file.logins);
  const [index, ...others] = await Promise.allSettled([
    openAs("index", file.index, Index),
    openAs("details", file.details, Details),
    ...ids.map((id) => openAs(loginSlot(id), file.logins[id]!, Secrets)),
  ]);
  const isOpen = [index, ...others].map(({ status }) => status === "fulfilled");
  if (!isOpen.includes(true)) return "wrong_passphrase";
  if (isOpen.includes(false) || index.status === "rejected") return "bad_file"; // only some of it is damaged
  const listed = index.value.map(({ id }) => id);
  if (listed.sort().join() !== ids.sort().join()) return "bad_file";

  await vault.replace(file, mayReplace);
  return "ok";
}

function readBackup(backup: string): VaultFile | null {
  if (backup.length > MAX_BACKUP_SIZE) return null;
  try {
    return VaultFile.parse(JSON.parse(backup));
  } catch {
    return null;
  }
}
