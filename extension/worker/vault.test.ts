import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCK_AFTER_MS } from "../../shared/config.ts";
import { memoryStore } from "./memory-store.ts";
import { createVault, SESSION_ID } from "./vault.ts";

const PASSPHRASE = "maple-tiger-ocean-violin-desk";
const MINUTE = 60_000;
const shop = { name: "shop", sites: ["https://shop.example"], username: "priya.s", password: "S3cret!pass" };

/** A vault with stores in memory and a clock the test controls. */
function emptyVault() {
  const local = memoryStore();
  const session = memoryStore();
  const clock = { time: 1_000_000 };
  const vault = createVault({ local, session, now: () => clock.time });
  return { vault, local, session, clock };
}

async function openVault() {
  const parts = emptyVault();
  await parts.vault.create(PASSPHRASE);
  return parts;
}

// ---- Opening and locking ----

test("a new vault opens with its passphrase", async () => {
  const { vault } = emptyVault();
  assert.equal(await vault.state(), "none");
  assert.equal(await vault.unlock(PASSPHRASE), false); // nothing to unlock

  await vault.create(PASSPHRASE);
  assert.equal(await vault.state(), "unlocked");
  await vault.lock();
  assert.equal(await vault.state(), "locked");
  assert.equal(await vault.unlock(PASSPHRASE), true);
  assert.equal(await vault.state(), "unlocked");
});

test("wrong passphrase does not unlock", async () => {
  const { vault } = await openVault();
  await vault.lock();
  assert.equal(await vault.unlock("maple-tiger-ocean-violin-dusk"), false);
  assert.equal(await vault.state(), "locked");
});

test("a weak passphrase can't create a vault", async () => {
  const { vault } = emptyVault();
  await assert.rejects(vault.create("too short"), /16 characters/);
  assert.equal(await vault.state(), "none");
});

test("a vault never looks locked while it is being created", async () => {
  const { local, session, clock } = emptyVault();
  const seen: string[] = [];
  const watched = {
    ...local,
    set: async (key: string, value: unknown) => {
      await local.set(key, value);
      seen.push(await vault.state()); // the panel asks every second, so it can ask right now
    },
  };
  const vault = createVault({ local: watched, session, now: () => clock.time });
  await vault.create(PASSPHRASE);
  assert.deepEqual(seen, ["unlocked"]);
});

test("creating a vault never replaces the one you have", async () => {
  const { vault } = await openVault();
  await vault.saveLogin(shop);
  await assert.rejects(vault.create("another-long-passphrase"), /already/);
  assert.equal((await vault.logins()).length, 1);
});

test("while locked, nothing can be read or changed", async () => {
  const { vault } = await openVault();
  await vault.saveLogin(shop);
  const id = (await vault.logins())[0]!.id;
  await vault.lock();

  await assert.rejects(vault.logins(), /locked/);
  await assert.rejects(vault.details(), /locked/);
  await assert.rejects(vault.openLogin(id), /locked/);
  await assert.rejects(vault.saveLogin({ ...shop, name: "other" }), /locked/);
  await assert.rejects(vault.deleteLogin(id), /locked/);
  await assert.rejects(vault.saveDetail({ kind: "NAME", values: ["Priya Sharma"] }), /locked/);
  await assert.rejects(vault.deleteDetail("MY_NAME"), /locked/);
});

test("locking clears everything in session storage except the session ID", async () => {
  const { vault, session } = await openVault();
  await session.set(SESSION_ID, "session-1");
  await session.set("record", ["something the agent saw"]);
  await vault.lock();
  assert.deepEqual(await session.keys(), [SESSION_ID]);
});

test("locks after 30 minutes without agent activity", async () => {
  const { vault, session, clock } = await openVault();
  clock.time += 29 * MINUTE;
  assert.equal(await vault.state(), "unlocked");
  await vault.touch();
  clock.time += 2 * MINUTE; // 31 minutes since opening, 2 since the agent did something
  assert.equal(await vault.state(), "unlocked");

  clock.time += LOCK_AFTER_MS - 2 * MINUTE;
  await assert.rejects(vault.logins(), /locked/); // even if nobody asks for the state first
  assert.equal(await vault.state(), "locked");
  assert.deepEqual(await session.keys(), []);
});

test("activity after the time is up does not keep the vault open", async () => {
  const { vault, clock } = await openVault();
  clock.time += LOCK_AFTER_MS;
  await vault.touch();
  assert.equal(await vault.state(), "locked");
});

// ---- What is stored ----

test("stored vault contains nothing readable", async () => {
  const { vault, local } = await openVault();
  await vault.saveLogin({ ...shop, name: "my-favourite-shop" });
  await vault.saveDetail({ kind: "NAME", values: ["Priya Sharma"] });
  const text = local.text();
  // All long enough that encrypted text won't contain them by chance.
  for (const secret of ["my-favourite-shop", "shop.example", shop.username, shop.password, "Sharma", "MY_NAME", PASSPHRASE]) {
    assert.ok(!text.includes(secret), secret);
  }
});

test("session storage never holds a password", async () => {
  const { vault, session } = await openVault();
  await vault.saveLogin(shop);
  const id = (await vault.logins())[0]!.id;
  assert.equal((await vault.openLogin(id)).password, shop.password);
  assert.ok(!session.text().includes(shop.password));
  assert.ok(!session.text().includes(PASSPHRASE));
});

test("a sealed login can't be moved to another slot", async () => {
  const { vault, local } = await openVault();
  await vault.saveLogin(shop);
  await vault.saveLogin({ ...shop, name: "bank", sites: ["https://bank.example"], password: "other-pass" });
  const [first, second] = await vault.logins();

  const saved = (await local.get("vault")) as { logins: Record<string, unknown> };
  const { [first!.id]: a, [second!.id]: b } = saved.logins;
  saved.logins = { [first!.id]: b, [second!.id]: a };
  await local.set("vault", saved);

  await assert.rejects(vault.openLogin(first!.id));
  await assert.rejects(vault.openLogin(second!.id));
});

// ---- Logins ----

test("a login can be saved, changed and deleted", async () => {
  const { vault } = await openVault();
  await vault.saveLogin(shop);
  const { id } = (await vault.logins())[0]!;
  assert.deepEqual(await vault.logins(), [{ id, name: "shop", sites: ["https://shop.example"] }]);

  await vault.saveLogin({ ...shop, id, name: "my-shop", password: "new-pass" });
  assert.deepEqual(await vault.logins(), [{ id, name: "my-shop", sites: ["https://shop.example"] }]);
  assert.deepEqual(await vault.openLogin(id), { username: "priya.s", password: "new-pass" });

  await vault.deleteLogin(id);
  assert.deepEqual(await vault.logins(), []);
  await assert.rejects(vault.openLogin(id), /no such login/i);
});

test("an empty password keeps the saved one, but a new login needs one", async () => {
  const { vault } = await openVault();
  await assert.rejects(vault.saveLogin({ ...shop, password: "" }), /password/);
  await vault.saveLogin(shop);
  const { id } = (await vault.logins())[0]!;
  await vault.saveLogin({ ...shop, id, username: "new-name", password: "" });
  assert.deepEqual(await vault.openLogin(id), { username: "new-name", password: shop.password });
});

test("login names are simple and unique", async () => {
  const { vault } = await openVault();
  await vault.saveLogin(shop);
  for (const name of ["", "My Shop", "Shop", "shop.example", "a".repeat(41)]) {
    await assert.rejects(vault.saveLogin({ ...shop, name }), /name/i, name);
  }
  await assert.rejects(vault.saveLogin(shop), /already/);
  assert.equal((await vault.logins()).length, 1);
});

test("saving two logins at once keeps both", async () => {
  const { vault } = await openVault();
  await Promise.all([vault.saveLogin(shop), vault.saveLogin({ ...shop, name: "bank" })]);
  assert.deepEqual((await vault.logins()).map((login) => login.name), ["shop", "bank"]);
});

test("sites must be exact", async () => {
  const { vault } = await openVault();
  const sites = [
    "https://shop.example/login?next=1",
    "https://SHOP.example",
    " https://www.shop.example ",
    "http://localhost:3000",
    "http://127.0.0.1:3000/",
  ];
  await vault.saveLogin({ ...shop, sites });
  assert.deepEqual((await vault.logins())[0]!.sites, [
    "https://shop.example", // written twice above, saved once
    "https://www.shop.example",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ]);

  const refused = ["http://shop.example", "shop.example", "ftp://shop.example", "http://localhost.shop.example", "https://*.shop.example", ""];
  for (const site of refused) {
    await assert.rejects(vault.saveLogin({ ...shop, name: "other", sites: [site] }), /https/, site);
  }
  await assert.rejects(vault.saveLogin({ ...shop, name: "other", sites: [] }), /https/);
});

// ---- My details ----

test("each detail gets its own label, which it keeps", async () => {
  const { vault } = await openVault();
  await vault.saveDetail({ kind: "EMAIL", values: ["one@mail.example"] });
  await vault.saveDetail({ kind: "EMAIL", values: [" two@mail.example ", ""] });
  await vault.saveDetail({ kind: "PHONE", values: ["+91 98765 43210"] });
  await vault.saveDetail({ label: "MY_EMAIL", kind: "EMAIL", values: ["new@mail.example"] });
  assert.deepEqual(await vault.details(), [
    { label: "MY_EMAIL", kind: "EMAIL", values: ["new@mail.example"] },
    { label: "MY_EMAIL_2", kind: "EMAIL", values: ["two@mail.example"] },
    { label: "MY_PHONE", kind: "PHONE", values: ["+91 98765 43210"] },
  ]);
  await assert.rejects(vault.saveDetail({ label: "MY_BOSS", kind: "NAME", values: ["Asha"] }), /no such detail/i);
});

test("a deleted detail's label is never given to another one", async () => {
  const { vault } = await openVault();
  await vault.saveDetail({ kind: "EMAIL", values: ["one@mail.example"] });
  await vault.saveDetail({ kind: "EMAIL", values: ["two@mail.example"] });
  await vault.deleteDetail("MY_EMAIL_2");
  await vault.saveDetail({ kind: "EMAIL", values: ["three@mail.example"] });
  assert.deepEqual((await vault.details()).map((detail) => detail.label), ["MY_EMAIL", "MY_EMAIL_3"]);
});

test("saving two details at once keeps both", async () => {
  const { vault } = await openVault();
  await Promise.all([
    vault.saveDetail({ kind: "EMAIL", values: ["one@mail.example"] }),
    vault.saveDetail({ kind: "PHONE", values: ["+91 98765 43210"] }),
  ]);
  assert.deepEqual((await vault.details()).map((detail) => detail.label), ["MY_EMAIL", "MY_PHONE"]);
});

test("details shorter than 2 letters or digits are rejected", async () => {
  const { vault } = await openVault();
  for (const values of [["J"], ["J."], ["--"], ["Jo", "J"], [], [" "]]) {
    await assert.rejects(vault.saveDetail({ kind: "NAME", values }), /2 letters or digits/);
  }
  await vault.saveDetail({ kind: "NAME", values: ["Jo", "प्रिया"] });
  assert.equal((await vault.details()).length, 1);
});

test("starting over deletes the vault and everything in memory", async () => {
  const { vault, local, session } = await openVault();
  await vault.saveLogin(shop);
  await local.set("pairingKey", "stays");
  await session.set("record", ["something"]);
  await vault.destroy();
  assert.equal(await vault.state(), "none");
  assert.deepEqual(await local.keys(), ["pairingKey"]);
  assert.deepEqual(await session.keys(), []);
  await vault.create(PASSPHRASE);
  assert.deepEqual(await vault.logins(), []);
});

test("a lock ends what was started before it, even if you unlock again", async () => {
  const { vault } = await openVault();
  const before = vault.untilLock();
  assert.equal(before.aborted, false);
  await vault.lock();
  await vault.unlock(PASSPHRASE);
  assert.equal(before.aborted, true);
  assert.equal(vault.untilLock().aborted, false);
});

test("forgetting clears everything except what keeps the vault open", async () => {
  const { vault, session } = await openVault();
  await session.set("labels", "something private");
  await session.set(SESSION_ID, "one");
  await vault.forget();
  assert.equal(await vault.state(), "unlocked");
  assert.equal(await session.get("labels"), undefined);
  assert.equal(await session.get(SESSION_ID), "one");
});
