import { test } from "node:test";
import assert from "node:assert/strict";
import { addSettings, joinAdded, NOTHING_ADDED, removeSettings, type Settings, type Wanted } from "./settings.ts";

const rules: Wanted = { deny: ["Read(~/.config/kavach/**)", "Edit(~/Kavach/**)"], sandbox: null };
const withSandbox: Wanted = { ...rules, sandbox: ["~/.config/kavach"] };

test("rules and sandbox are added to empty settings", () => {
  const { after } = addSettings({}, withSandbox);
  assert.deepEqual(after, {
    permissions: { deny: rules.deny },
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      credentials: { files: [{ path: "~/.config/kavach", mode: "deny" }] },
    },
  });
});

const existing: Record<string, Settings> = {
  nothing: {},
  "other settings": { theme: "dark", permissions: { allow: ["Bash(npm test)"], defaultMode: "acceptEdits" }, hooks: { Stop: [] } },
  "other rules": { permissions: { deny: ["Read(./.env)"] } },
  "one of our rules": { permissions: { deny: ["Edit(~/Kavach/**)", "WebFetch"] } },
  "empty lists": { permissions: { deny: [] }, sandbox: { credentials: { files: [] } } },
  "a sandbox of their own": {
    sandbox: { enabled: true, allowUnsandboxedCommands: true, network: { allowedDomains: ["example.com"] }, credentials: { files: [{ path: "~/.npmrc", mode: "deny" }] } },
  },
};

for (const [name, before] of Object.entries(existing)) {
  test(`with ${name}: nothing is lost, and removing gives back exactly what was there`, () => {
    const untouched = structuredClone(before);
    for (const wanted of [rules, withSandbox]) {
      const { after, added } = addSettings(before, wanted);
      assert.deepEqual(before, untouched); // the original isn't changed
      assertKept(before, after);
      for (const rule of wanted.deny) assert.equal(after.permissions?.deny?.filter((one) => one === rule).length, 1);
      assert.deepEqual(removeSettings(after, added), before);
    }
  });
}

/** Everything in "before" is still in "after", and lists only got longer. */
function assertKept(before: unknown, after: unknown): void {
  if (Array.isArray(before)) return assert.deepEqual((after as unknown[]).slice(0, before.length), before);
  if (typeof before !== "object" || before === null) return assert.deepEqual(after, before);
  for (const [name, value] of Object.entries(before)) assertKept(value, (after as Record<string, unknown>)[name]);
}

test("doing it twice adds nothing, and what was added before is still known", () => {
  const first = addSettings({ theme: "dark" }, rules);
  const second = addSettings(first.after, withSandbox); // now also with the sandbox
  assert.deepEqual(removeSettings(second.after, joinAdded(first.added, second.added)), { theme: "dark" });
  const third = addSettings(second.after, withSandbox);
  assert.deepEqual(third.after, second.after);
  assert.deepEqual(third.added, NOTHING_ADDED);
});

test("a sandbox that the user turned off stays off, and that is said", () => {
  const before = { sandbox: { enabled: false } };
  const { after, inTheWay } = addSettings(before, withSandbox);
  assert.deepEqual(after.sandbox, before.sandbox);
  assert.deepEqual(inTheWay, ["sandbox.enabled is false"]);
  const loose = addSettings({ sandbox: { allowUnsandboxedCommands: true } }, withSandbox);
  assert.equal(loose.after.sandbox?.allowUnsandboxedCommands, true);
  assert.deepEqual(loose.inTheWay, ["sandbox.allowUnsandboxedCommands is true"]);
});

test("what the user changed after setup is kept", () => {
  const { after, added } = addSettings({}, withSandbox);
  after.permissions!.deny!.push("Read(./secret)");
  after.sandbox!.failIfUnavailable = false;
  assert.deepEqual(removeSettings(after, added), { permissions: { deny: ["Read(./secret)"] }, sandbox: { failIfUnavailable: false } });
  assert.deepEqual(removeSettings({ theme: "dark" }, added), { theme: "dark" }); // or removed it all already
});

test("settings of an unexpected shape are refused", () => {
  for (const bad of [[], "text", { permissions: [] }, { permissions: { deny: "Read" } }, { sandbox: true }, { sandbox: { credentials: { files: {} } } }]) {
    assert.throws(() => addSettings(bad as Settings, withSandbox), /isn't what setup expected/, JSON.stringify(bad));
  }
});
