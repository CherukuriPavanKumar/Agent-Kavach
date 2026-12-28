import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { exportVault, importVault } from "./backup.ts";
import { memoryStore } from "./memory-store.ts";
import { deriveKey, seal } from "./vault-crypto.ts";
import { createVault } from "./vault.ts";

const PASSPHRASE = "maple-tiger-ocean-violin-desk";
const OTHER_PASSPHRASE = "purple-anchor-winter-guitar-lamp";
const shop = { name: "shop", sites: ["https://shop.example"], username: "priya.s", password: "S3cret!pass" };

function emptyVault() {
  const local = memoryStore();
  const session = memoryStore();
  return { vault: createVault({ local, session, now: () => 1_000_000 }), local, session };
}

async function filledVault(passphrase = PASSPHRASE) {
  const parts = emptyVault();
  await parts.vault.create(passphrase);
  await parts.vault.saveLogin(shop);
  await parts.vault.saveDetail({ kind: "EMAIL", values: ["priya@example.com"] });
  return parts;
}

test("round trip", async () => {
  const { vault: old } = await filledVault();
  await old.saveLogin({ ...shop, name: "bank", password: "An0ther!pass" });
  await old.saveDetail({ kind: "PHONE", values: ["98765 43210"] });
  await old.deleteDetail("MY_PHONE");
  const file = await exportVault(old);

  const { vault, session } = emptyVault();
  assert.equal(await importVault(file, PASSPHRASE, vault, true), "ok");
  assert.equal(await vault.state(), "locked");
  assert.deepEqual(await session.keys(), []);
  assert.equal(await vault.unlock(PASSPHRASE), true);
  assert.deepEqual(await vault.logins(), await old.logins());
  assert.deepEqual(await vault.details(), await old.details());
  for (const { id } of await old.logins()) assert.deepEqual(await vault.openLogin(id), await old.openLogin(id));
  await vault.saveDetail({ kind: "PHONE", values: ["91234 56789"] });
  assert.equal((await vault.details()).at(-1)!.label, "MY_PHONE_2"); // used labels are remembered too
});

test("there is nothing to export without a vault", async () => {
  await assert.rejects(exportVault(emptyVault().vault), /no vault/);
});

test("the file contains nothing readable", async () => {
  const { vault } = await filledVault();
  const file = await exportVault(vault);
  for (const secret of ["shop", "priya", "S3cret", "EMAIL", PASSPHRASE]) assert.equal(file.includes(secret), false, secret);
  assert.deepEqual(Object.keys(JSON.parse(file)).sort(), ["details", "index", "kdf", "logins", "version"]);
});

test("importing replaces the vault and locks it", async () => {
  const { vault: old } = await filledVault(OTHER_PASSPHRASE);
  const { vault, session } = emptyVault();
  await vault.create(PASSPHRASE);
  await session.set("labels", "something private");
  assert.equal(await importVault(await exportVault(old), OTHER_PASSPHRASE, vault, true), "ok");
  assert.deepEqual(await session.keys(), []);
  assert.equal(await vault.unlock(PASSPHRASE), false);
  assert.equal(await vault.unlock(OTHER_PASSPHRASE), true);
  assert.equal((await vault.logins())[0]!.name, "shop");
});

test("a failed import keeps the current vault", async () => {
  const { vault, local } = await filledVault();
  const before = local.text();
  const file = await exportVault((await filledVault(OTHER_PASSPHRASE)).vault);
  assert.equal(await importVault(file, PASSPHRASE, vault, true), "wrong_passphrase");
  assert.equal(await importVault("{}", PASSPHRASE, vault, true), "bad_file");
  assert.equal(local.text(), before);
  assert.equal(await vault.state(), "unlocked"); // nothing happened to it
  assert.equal((await vault.logins()).length, 1);
});

test("a damaged or huge file is refused", async () => {
  const { vault } = await filledVault();
  const file = await exportVault(vault);
  const target = emptyVault();
  const result = (text: string) => importVault(text, PASSPHRASE, target.vault, true);
  type Parts = { version: number; kdf: Record<string, unknown>; index: { data: string }; details: unknown; logins: Record<string, { iv: string; data: string }> };
  const changed = (change: (parts: Parts) => void) => {
    const parts = JSON.parse(file) as Parts;
    change(parts);
    return JSON.stringify(parts);
  };
  const [id] = Object.keys((JSON.parse(file) as Parts).logins) as [string];

  for (const text of ["", "hello", "null", "[]", file.slice(0, -10)]) assert.equal(await result(text), "bad_file", text.slice(0, 20));
  assert.equal(await result(file + " ".repeat(5_000_001)), "bad_file");
  for (const rounds of [1, 599_999, 10_000_001, 600_000.5, "600000"]) {
    assert.equal(await result(changed(({ kdf }) => (kdf.rounds = rounds))), "bad_file", String(rounds));
  }
  assert.equal(await result(changed(({ kdf }) => (kdf.salt = "AAAA"))), "bad_file");
  assert.equal(await result(changed((parts) => (parts.version = 2))), "bad_file");
  assert.equal(await result(changed((parts) => (parts.details = null))), "bad_file");
  // The passphrase is right, but one part was changed, is missing or doesn't belong.
  const flip = (text: string) => (text[5] === "A" ? "B" : "A");
  assert.equal(await result(changed(({ index }) => (index.data = index.data.slice(0, 5) + flip(index.data) + index.data.slice(6)))), "bad_file");
  assert.equal(await result(changed(({ logins }) => (logins[id]!.data = logins[id]!.data.slice(4)))), "bad_file");
  assert.equal(await result(changed(({ logins }) => delete logins[id])), "bad_file");
  assert.equal(await result(changed(({ logins }) => (logins.other = logins[id]!))), "bad_file");
  assert.equal(await target.vault.state(), "none");
});

test("what is inside must be what a vault holds", async () => {
  const { vault } = await filledVault();
  const file = JSON.parse(await exportVault(vault)) as { kdf: { rounds: number; salt: string }; index: unknown; logins: object };
  const key = await deriveKey(PASSPHRASE, Uint8Array.fromBase64(file.kdf.salt, { alphabet: "base64url" }), file.kdf.rounds);
  const [id] = Object.keys(file.logins);
  for (const index of ["text", [{ id }], [{ id, name: "shop", sites: "https://shop.example" }]]) {
    const text = JSON.stringify({ ...file, index: await seal(key, "index", index) });
    assert.equal(await importVault(text, PASSPHRASE, emptyVault().vault, true), "bad_file");
  }
});

test("a vault made while a backup is being checked isn't replaced", async () => {
  const file = await exportVault((await filledVault(OTHER_PASSPHRASE)).vault);
  const { vault } = emptyVault();
  const importing = importVault(file, OTHER_PASSPHRASE, vault, false); // there is nothing to replace yet
  await vault.create(PASSPHRASE);
  await assert.rejects(importing, /already a vault/);
  assert.equal(await vault.unlock(PASSPHRASE), true);
});

test("unlocking the old vault during an import doesn't open the new one", async () => {
  const file = await exportVault((await filledVault(OTHER_PASSPHRASE)).vault);
  const { vault, local } = await filledVault();
  await vault.lock();
  const slow = vault.unlock(PASSPHRASE);
  await local.set("vault", JSON.parse(file)); // the import finishes first
  assert.equal(await slow, false);
  assert.equal(await vault.state(), "locked");
});

// This file was made by version 1 itself, before version 2 changed anything. Never make it again.
const version1 = await readFile(new URL("../../tests/fixtures/v1-backup.json", import.meta.url), "utf8");

async function checkVersion1(vault: ReturnType<typeof emptyVault>["vault"]) {
  assert.equal(await vault.unlock(PASSPHRASE), true);
  const [login, ...others] = await vault.logins();
  assert.deepEqual(others, []);
  assert.deepEqual(login, { id: login!.id, name: "shop", sites: ["https://shop.example"] });
  assert.deepEqual(await vault.openLogin(login!.id), { username: "priya.sharma@example.com", password: "S3cret!pass-word" });
  assert.deepEqual(await vault.details(), [{ label: "MY_NAME", kind: "NAME", values: ["Priya Sharma"] }]);
}

test("a version 1 backup opens", async () => {
  const { vault } = emptyVault();
  assert.equal(await importVault(version1, PASSPHRASE, vault, false), "ok");
  await checkVersion1(vault);
});

test("a version 1 vault already in the browser opens, and can be changed", async () => {
  const { vault, local } = emptyVault();
  await local.set("vault", JSON.parse(version1));
  await checkVersion1(vault);
  await vault.saveLogin({ ...shop, name: "bank" });
  assert.deepEqual((await vault.logins()).map(({ name }) => name), ["shop", "bank"]);
});

const codeKey = "JBSWY3DPEHPK3PXP";

test("a login's code key is saved, kept, removed and backed up like its password", async () => {
  const { vault: old, local } = emptyVault();
  await old.create(PASSPHRASE);
  await old.saveLogin({ ...shop, code: "jbsw y3dp ehpk 3pxp" });
  const { id, ...info } = (await old.logins())[0]!;
  assert.deepEqual(info, { name: "shop", sites: shop.sites, codeDigits: 6 }); // the list never has the key
  const code = { secret: codeKey, digits: 6, period: 30, hash: "SHA-1" };
  assert.deepEqual(await old.openLogin(id), { username: shop.username, password: shop.password, code });
  assert.equal(JSON.stringify(await local.get("vault")).includes(codeKey), false);

  const { vault } = emptyVault();
  assert.equal(await importVault(await exportVault(old), PASSPHRASE, vault, false), "ok");
  await vault.unlock(PASSPHRASE);
  assert.deepEqual(await vault.openLogin(id), await old.openLogin(id));

  await vault.saveLogin({ ...shop, id, password: "", code: "" }); // left empty while changing something else
  assert.deepEqual((await vault.openLogin(id)).code, code);
  await assert.rejects(vault.saveLogin({ ...shop, id, code: "123456" }), /setup key/);
  assert.deepEqual((await vault.openLogin(id)).code, code);
  await vault.saveLogin({ ...shop, id, password: "", removeCode: true });
  assert.deepEqual(await vault.openLogin(id), { username: shop.username, password: shop.password });
  assert.equal((await vault.logins())[0]!.codeDigits, undefined);
});

test("a code key can be added to a login of version 1", async () => {
  const { vault } = emptyVault();
  await importVault(version1, PASSPHRASE, vault, false);
  await checkVersion1(vault);
  const [login] = await vault.logins();
  await vault.saveLogin({ ...login!, username: "priya.sharma@example.com", password: "", code: codeKey });
  const saved = await vault.openLogin(login!.id);
  assert.equal(saved.password, "S3cret!pass-word");
  assert.equal(saved.code?.secret, codeKey);
});
