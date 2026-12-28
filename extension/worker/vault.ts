// The vault: your logins and details, encrypted on disk.
// While it is unlocked, only its key is in memory. Each login is decrypted when needed and never kept.
import { KDF_ROUNDS, LOCK_AFTER_MS } from "../../shared/config.ts";
import { fromBase64Url, toBase64Url } from "../../shared/bytes.ts";
import { createQueue } from "./in-turn.ts";
import { isStrongEnough } from "./passphrase.ts";
import type { Store } from "./store.ts";
import { parseCodeKey, type CodeKey } from "./totp.ts";
import { deriveKey, exportKey, importKey, open, seal, type Sealed } from "./vault-crypto.ts";

export type VaultState = "none" | "locked" | "unlocked";
/** "codeDigits" is only there if the login has a key for one-time codes. */
export type LoginInfo = { id: string; name: string; sites: string[]; codeDigits?: CodeKey["digits"] };
export type LoginInput = {
  id?: string; name: string; sites: string[]; username: string; password: string;
  code?: string; // the setup key, as you typed it
  removeCode?: boolean;
};
export type Detail = { label: string; kind: DetailKind; values: string[] };
export type DetailInput = { label?: string; kind: DetailKind; values: string[] };
export type DetailKind = "NAME" | "EMAIL" | "PHONE" | "ADDRESS" | "OTHER";
export type Vault = ReturnType<typeof createVault>;

/** A login as it was when it was typed, still encrypted. */
export type FilledLogin = { id: string; sealed: Sealed };

export type LoginSecrets = { username: string; password: string; code?: CodeKey };
/** "last" is the highest number each kind has had, so a deleted detail's label is never used again. */
export type DetailBook = { list: Detail[]; last: Partial<Record<DetailKind, number>> };
export type VaultFile = {
  version: 1;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; rounds: number; salt: string };
  index: Sealed; // LoginInfo[]
  logins: Record<string, Sealed>; // LoginSecrets, by login ID
  details: Sealed; // DetailBook
};

const VAULT = "vault"; // in local storage
const KEY = "vaultKey"; // in session storage, only while unlocked
const LAST_ACTIVE = "lastActive"; // in session storage
/** In session storage: which agent session we last spoke to. Locking keeps it. */
export const SESSION_ID = "lastSession";
/** In session storage: the names of the sites the agent has read. Locking keeps them, because the agent still knows what it read. */
export const READ_SITES = "readSites";

export const loginSlot = (id: string) => `login:${id}`;

export function createVault({ local, session, now }: { local: Store; session: Store; now: () => number }) {
  let untilNextLock = new AbortController(); // aborted by the next lock
  const inTurn = createQueue(); // two changes at the same time would each overwrite the other's work

  /** The vault as it is saved, encrypted. */
  async function readFile(): Promise<VaultFile | undefined> {
    return (await local.get(VAULT)) as VaultFile | undefined;
  }

  /** Also locks the vault if its time is up. */
  async function state(): Promise<VaultState> {
    if (!(await readFile())) return "none";
    if (!(await session.get(KEY))) return "locked";
    const lastActive = (await session.get(LAST_ACTIVE)) as number;
    if (now() - lastActive < LOCK_AFTER_MS) return "unlocked";
    await lock();
    return "locked";
  }

  async function create(passphrase: string): Promise<void> {
    if (!isStrongEnough(passphrase)) {
      throw new Error("Use at least 16 characters, with at least 5 different ones.");
    }
    return inTurn(async () => {
      if (await readFile()) throw new Error("There is already a vault.");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(passphrase, salt, KDF_ROUNDS);
      const file: VaultFile = {
        version: 1,
        kdf: { name: "PBKDF2", hash: "SHA-256", rounds: KDF_ROUNDS, salt: toBase64Url(salt) },
        index: await seal(key, "index", []),
        logins: {},
        details: await seal(key, "details", { list: [], last: {} } satisfies DetailBook),
      };
      await keepKey(key); // first, so that the new vault never looks locked
      await local.set(VAULT, file);
    });
  }

  /** Gives false if the passphrase is wrong. */
  async function unlock(passphrase: string): Promise<boolean> {
    const file = await readFile();
    const salt = file && fromBase64Url(file.kdf.salt);
    if (!file || !salt) return false;
    const key = await deriveKey(passphrase, salt, file.kdf.rounds);
    try {
      await open(key, "index", file.index); // only the right key can open it
    } catch {
      return false;
    }
    return inTurn(async () => {
      // Making the key takes a moment. By now a backup may have been put in this vault's place.
      if ((await readFile())?.kdf.salt !== file.kdf.salt) return false;
      await keepKey(key);
      return true;
    });
  }

  async function keepKey(key: CryptoKey): Promise<void> {
    await session.set(LAST_ACTIVE, now());
    await session.set(KEY, await exportKey(key));
  }

  async function lock(): Promise<void> {
    untilNextLock.abort();
    untilNextLock = new AbortController();
    await session.remove(KEY); // first, so that nothing can be opened from here on
    await session.remove(LAST_ACTIVE);
    await forget();
  }

  /** Clears everything that was remembered about pages, but leaves the vault as it is. */
  async function forget(): Promise<void> {
    for (const name of await session.keys()) {
      if (![SESSION_ID, READ_SITES, KEY, LAST_ACTIVE].includes(name)) await session.remove(name);
    }
  }

  /** Aborted at the next lock, so that a request notices it even if you have unlocked again since. */
  function untilLock(): AbortSignal {
    return untilNextLock.signal;
  }

  /** Deletes the vault for good. For when the passphrase is forgotten. */
  function destroy(): Promise<void> {
    return inTurn(async () => {
      await lock();
      await local.remove(VAULT);
    });
  }

  /** Puts another vault in its place, and leaves it locked. */
  function replace(file: VaultFile, mayReplace: boolean): Promise<void> {
    return inTurn(async () => {
      if (!mayReplace && (await readFile())) throw new Error("There is already a vault.");
      await lock(); // first, because the key in memory doesn't fit the new vault
      await local.set(VAULT, file);
    });
  }

  /** Call this when the agent does something. It starts the 30 minutes again. */
  async function touch(): Promise<void> {
    if ((await state()) === "unlocked") await session.set(LAST_ACTIVE, now());
  }

  async function unlocked(): Promise<{ file: VaultFile; key: CryptoKey }> {
    const opened = (await state()) === "unlocked";
    const file = await readFile();
    const key = await session.get(KEY);
    if (!opened || !file || !key) throw new Error("The vault is locked.");
    return { file, key: await importKey(key as string) };
  }

  async function logins(): Promise<LoginInfo[]> {
    const { file, key } = await unlocked();
    return (await open(key, "index", file.index)) as LoginInfo[];
  }

  /** Decrypts one login. Use it at once and don't store it. */
  async function openLogin(id: string): Promise<LoginSecrets> {
    return openEncrypted(await encryptedLogin(id));
  }

  async function encryptedLogin(id: string): Promise<FilledLogin> {
    const { file } = await unlocked();
    const sealed = file.logins[id];
    if (!sealed) throw new Error("There is no such login.");
    return { id, sealed };
  }

  /** Opens a login as it was, even if it has been changed or deleted since. Don't store it. */
  async function openEncrypted({ id, sealed }: FilledLogin): Promise<LoginSecrets> {
    const { key } = await unlocked();
    return (await open(key, loginSlot(id), sealed)) as LoginSecrets;
  }

  /** Adds a login, or changes the one with this ID. An empty password or setup key then keeps the saved one. */
  function saveLogin(input: LoginInput): Promise<void> {
    return inTurn(async () => {
      const { file, key } = await unlocked();
      const index = await logins();
      const id = input.id ?? crypto.randomUUID();
      const before = input.id ? await openLogin(input.id) : null;
      const code = input.code?.trim() ? checkCodeKey(input.code) : input.removeCode ? undefined : before?.code;
      const login: LoginInfo = { id, name: checkName(input.name), sites: checkSites(input.sites), ...(code && { codeDigits: code.digits }) };
      if (index.some((other) => other.name === login.name && other.id !== id)) {
        throw new Error("There is already a login with that name.");
      }
      const password = input.password || before?.password;
      if (!password) throw new Error("A login needs a password.");

      const place = index.findIndex((other) => other.id === id);
      if (place === -1) index.push(login);
      else index[place] = login;
      const secrets: LoginSecrets = { username: input.username, password, ...(code && { code }) };
      file.logins[id] = await seal(key, loginSlot(id), secrets);
      file.index = await seal(key, "index", index);
      await local.set(VAULT, file);
    });
  }

  function deleteLogin(id: string): Promise<void> {
    return inTurn(async () => {
      const { file, key } = await unlocked();
      const index = await logins();
      delete file.logins[id];
      file.index = await seal(key, "index", index.filter((login) => login.id !== id));
      await local.set(VAULT, file);
    });
  }

  async function details(): Promise<Detail[]> {
    const { file, key } = await unlocked();
    return ((await open(key, "details", file.details)) as DetailBook).list;
  }

  /** Adds a detail, or changes the values of the one with this label. A label itself never changes. */
  function saveDetail(input: DetailInput): Promise<void> {
    return changeDetails(({ list, last }) => {
      const values = checkValues(input.values);
      if (input.label) {
        const saved = list.find((detail) => detail.label === input.label);
        if (!saved) throw new Error("There is no such detail.");
        saved.values = values;
        return;
      }
      const number = (last[input.kind] ?? 0) + 1;
      last[input.kind] = number;
      const label = number === 1 ? `MY_${input.kind}` : `MY_${input.kind}_${number}`;
      list.push({ label, kind: input.kind, values });
    });
  }

  function deleteDetail(label: string): Promise<void> {
    return changeDetails((book) => {
      book.list = book.list.filter((detail) => detail.label !== label);
    });
  }

  function changeDetails(change: (book: DetailBook) => void): Promise<void> {
    return inTurn(async () => {
      const { file, key } = await unlocked();
      const book = (await open(key, "details", file.details)) as DetailBook;
      change(book);
      file.details = await seal(key, "details", book);
      await local.set(VAULT, file);
    });
  }

  return {
    state, create, unlock, lock, destroy, replace, forget, untilLock, touch, file: readFile,
    logins, openLogin, encryptedLogin, openEncrypted, saveLogin, deleteLogin,
    details, saveDetail, deleteDetail,
  };
}

function checkCodeKey(text: string): CodeKey {
  const key = parseCodeKey(text);
  if (!key) throw new Error("That isn't a setup key. It has at least 16 letters and digits, or starts with otpauth://totp/");
  return key;
}

function checkName(name: string): string {
  if (!/^[a-z0-9-]{1,40}$/.test(name)) {
    throw new Error("A login's name can have only small letters, digits and dashes, up to 40.");
  }
  return name;
}

/** Shortens each address to its site, such as https://shop.example, and removes repeats. */
function checkSites(addresses: string[]): string[] {
  const sites = addresses.map((address) => {
    const url = parseAddress(address);
    const ownMachine = url?.hostname === "localhost" || url?.hostname === "127.0.0.1";
    const safe = url?.protocol === "https:" || (url?.protocol === "http:" && ownMachine);
    // Each site is written out in full. A * would look as if it covered several, but match none.
    return url && safe && !url.hostname.includes("*") ? url.origin : null;
  });
  if (sites.length === 0 || sites.includes(null)) {
    throw new Error("Write each site in full, starting with https://, such as https://shop.example");
  }
  return [...new Set(sites as string[])];
}

function parseAddress(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** One letter would match all over a page, so a value needs at least two letters or digits. */
function checkValues(values: string[]): string[] {
  const trimmed = values.map((value) => value.trim()).filter((value) => value !== "");
  const tooShort = (value: string) => (value.match(/[\p{L}\p{N}]/gu) ?? []).length < 2;
  if (trimmed.length === 0 || trimmed.some(tooShort)) {
    throw new Error("Each value needs at least 2 letters or digits.");
  }
  return trimmed;
}
