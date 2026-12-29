// setup, doctor and undo on a made-up home folder, with the real package and the real "claude" command.
// The browser's part is in tests/e2e/setup.spec.ts.
import { after, before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { buildPackage } from "../scripts/build-package.ts";
import { writeKey } from "../server/key-file.ts";
import type { Computer } from "./computer.ts";
import { examine } from "./doctor.ts";
import { findPlaces } from "./places.ts";
import { rulesFor } from "./plan.ts";
import { findProgram, run } from "./programs.ts";
import { readRecord } from "./record.ts";
import { install } from "./setup.ts";
import type { Terminal } from "./terminal.ts";
import { undo } from "./undo.ts";

const base = await mkdtemp(path.join(tmpdir(), "kavach commands "));
const pack = path.join(base, "package");
let claude: string | null = null;
before(async () => {
  await buildPackage({ out: pack });
  claude = await findProgram("claude", findPlaces({ platform: process.platform, env: process.env, home: homedir() })!, process.env);
  if (process.env.KAVACH_TEST_ALL) assert.ok(claude, "the workflow must install Claude Code");
});
after(() => rm(base, { recursive: true, force: true }));

const userSettings = '{\n  "theme": "dark",\n  "permissions": {\n    "deny": [\n      "Read(./.env)"\n    ]\n  }\n}\n';

/** A computer with a home folder of its own, and a person who answers each question with the option that has these words. */
async function person(t: TestContext, options: Partial<Computer> = {}) {
  const home = await mkdtemp(path.join(base, "home "));
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: path.join(home, ".claude"), KAVACH_HOME: path.join(home, ".config", "kavach"), DISABLE_AUTOUPDATER: "1" };
  const places = findPlaces({ platform: process.platform, env, home })!;
  await mkdir(path.dirname(places.claudeSettings), { recursive: true });
  await writeFile(places.claudeSettings, userSettings);
  process.env.KAVACH_HOME = places.keyFolder;
  const computer: Computer = {
    places,
    env,
    node: "26.13.1",
    browsers: [{ name: "Chrome", version: 158, profile: places.profiles.Chrome, program: "" }],
    claude,
    sandboxProblem: null,
    isWsl: false,
    pack,
    ...options,
  };
  const said: string[] = [];
  const asked: string[][] = [];
  const answers: string[] = [];
  const terminal: Terminal = {
    say: (text = "") => void said.push(text),
    heading: (text) => void said.push(text),
    async choose(question, options) {
      asked.push(options);
      const wanted = answers.shift();
      const at = options.findIndex((option) => wanted !== undefined && option.includes(wanted));
      if (at < 0) throw new Error(`No answer "${wanted}" to "${question}": ${options.join(" | ")}`);
      return at;
    },
  };
  t.after(() => rm(home, { recursive: true, force: true }));
  return { computer, places, terminal, asked, answers, text: () => said.join("\n"), forget: () => void said.splice(0) };
}

const settingsOf = async (file: string) => JSON.parse(await readFile(file, "utf8"));
const backupsIn = async (folder: string) => (await readdir(folder)).filter((name) => name.includes(".before-kavach-"));

const inHome = (file: string, { home }: { home: string }) => file.replace(home, "~");

test("shows every change in a few lines, asks once, and does what was shown", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t);
  me.answers.push("recommended");
  assert.equal(await install(me.terminal, me.computer), true);

  assert.equal(me.asked.length, 1);
  const text = me.text();
  assert.match(text, /^Step 1 of 4: Install/);
  const { kavach, claudeSettings, claudeConfig } = me.places;
  for (const shown of [...[kavach, claudeSettings, claudeConfig].map((file) => inHome(file, me.places)), "backup", "still can"]) assert.ok(text.includes(shown), shown);
  for (const { stops } of rulesFor(me.computer)) assert.ok(text.includes(stops), stops);
  assert.ok(existsSync(path.join(me.places.kavach, "extension", "manifest.json")));
  const settings = await settingsOf(me.places.claudeSettings);
  assert.equal(settings.theme, "dark");
  assert.equal(settings.permissions.deny[0], "Read(./.env)");
  assert.ok(settings.permissions.deny.includes("Edit(~/Kavach/**)"));
  assert.ok(settings.permissions.deny.some((rule: string) => rule.startsWith("Read(~/.config/kavach/")));
  assert.equal(settings.sandbox, undefined);
  assert.equal((await backupsIn(path.dirname(me.places.claudeSettings))).filter((name) => name.startsWith("settings.json")).length, 1);
});

test("the details show every rule word for word, before the question", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t);
  me.answers.push("details", "with the safety rules (recommended)");
  me.terminal.choose = ((choose) => async (question: string, options: string[]) => {
    if (me.asked.length === 1) for (const { rule } of rulesFor(me.computer)) assert.ok(me.text().includes(rule), rule);
    return choose(question, options);
  })(me.terminal.choose);
  await install(me.terminal, me.computer);
  assert.equal(me.asked.length, 2);
  assert.ok(!me.asked[0]!.some((option) => /sandbox|without/.test(option))); // the rarer choices are behind the details
  for (const part of ["Edit(~/Kavach/**)", me.places.claudeSettings, "mcpServers"]) assert.ok(me.text().includes(part), part);
  const { deny } = (await settingsOf(me.places.claudeSettings)).permissions;
  assert.deepEqual(deny.slice(1), rulesFor(me.computer).map(({ rule }) => rule)); // and nothing else was added
});

test("a No changes nothing at all", async (t) => {
  const me = await person(t);
  me.answers.push("change nothing");
  assert.equal(await install(me.terminal, me.computer), false);
  assert.equal(existsSync(me.places.kavach), false);
  assert.equal(await readFile(me.places.claudeSettings, "utf8"), userSettings);
  assert.deepEqual(await readdir(path.dirname(me.places.claudeSettings)), ["settings.json"]);
});

test("the second time there is nothing to change", async (t) => {
  const me = await person(t, { sandboxProblem: "No sandbox here." });
  me.answers.push("recommended");
  await install(me.terminal, me.computer);
  const settings = await readFile(me.places.claudeSettings, "utf8");
  const files = await readdir(path.dirname(me.places.claudeSettings));
  const record = await readRecord(me.places.kavach);

  me.forget();
  assert.equal(await install(me.terminal, me.computer), true); // without a question: there is no answer left
  assert.match(me.text(), /Step 1 of 4: Install\n.*already/s);
  assert.equal(await readFile(me.places.claudeSettings, "utf8"), settings);
  assert.deepEqual(await readdir(path.dirname(me.places.claudeSettings)), files);
  assert.deepEqual(await readRecord(me.places.kavach), record);
});

test("with only the optional sandbox missing, the second time asks nothing", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t);
  me.answers.push("recommended");
  await install(me.terminal, me.computer);
  assert.equal(await install(me.terminal, me.computer), true);
  assert.equal(me.asked.length, 1);
});

test("a newer Kavach is called an update", async (t) => {
  const me = await person(t, { claude: null });
  me.answers.push("Install", "Install");
  await install(me.terminal, me.computer);
  await writeFile(path.join(me.places.kavach, "server.mjs"), "an older one");
  me.forget();
  await install(me.terminal, me.computer);
  assert.match(me.text(), /Update Kavach in ~/);
});

test("after an interrupted setup, the next one does only what is left", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t);
  me.answers.push("recommended", "recommended");
  await assert.rejects(install(me.terminal, { ...me.computer, claude: path.join(base, "broken") })); // after the files and the rules
  me.forget();
  assert.equal(await install(me.terminal, me.computer), true);
  assert.match(me.text(), /Add Kavach to Claude Code/);
  assert.ok(!/Copy Kavach to|safety rules/.test(me.text()), me.text());
  assert.ok((await settingsOf(me.places.claudeSettings)).permissions.deny.includes("Edit(~/Kavach/**)"));
  assert.ok((await settingsOf(me.places.claudeConfig)).mcpServers.kavach);
});

test("undo after two runs gives back the user's own settings, and keeps the key and the extension", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t);
  await writeKey("the-key");
  me.answers.push("details", "without", "details", "sandbox");
  await install(me.terminal, me.computer);
  assert.equal(await readFile(me.places.claudeSettings, "utf8"), userSettings); // "without" leaves the settings alone
  await install(me.terminal, me.computer); // now with the rules and the sandbox
  assert.equal((await settingsOf(me.places.claudeSettings)).sandbox.enabled, true);

  me.answers.push("Remove");
  assert.equal(await undo(me.terminal, me.computer), true);
  assert.equal(await readFile(me.places.claudeSettings, "utf8"), userSettings);
  assert.equal(await readFile(path.join(me.places.keyFolder, "pairing.key"), "utf8"), "the-key");
  assert.deepEqual((await readdir(me.places.kavach)).sort(), ["extension", "setup.json"]);
  assert.match(me.text(), /deletes your vault/);

  me.forget();
  assert.equal(await undo(me.terminal, me.computer), true); // without a question
  assert.match(me.text(), /Nothing is left to undo/);
  me.answers.push("recommended");
  assert.equal(await install(me.terminal, me.computer), true); // and it can be installed again
});

test("an entry of the user's own comes back after undo", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t);
  const own = { type: "stdio", command: "node", args: ["/home/jo/AgentKavach/server/main.ts"], env: {} };
  await writeFile(me.places.claudeConfig, JSON.stringify({ mcpServers: { kavach: own } }));
  me.answers.push("recommended", "Remove");
  await install(me.terminal, me.computer);
  assert.match(me.text(), /Replace.*\n.*\/home\/jo\/AgentKavach\/server\/main\.ts/); // it says so without the details
  assert.deepEqual((await settingsOf(me.places.claudeConfig)).mcpServers.kavach.args, [path.join(me.places.kavach, "server.mjs")]);
  await undo(me.terminal, me.computer);
  assert.deepEqual((await settingsOf(me.places.claudeConfig)).mcpServers.kavach, own);
});

// Claude's command removes the old entry before it adds the new one. If setup is stopped in between, there is none.
test("an entry of the user's own also comes back after an interrupted setup", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const own = { type: "stdio", command: "node", args: ["/home/jo/AgentKavach/server/main.ts"], env: {} };
  for (const runsAgain of [false, true]) {
    const me = await person(t);
    await writeFile(me.places.claudeConfig, JSON.stringify({ mcpServers: { kavach: own } }));
    me.answers.push("recommended");
    await install(me.terminal, me.computer);
    await writeFile(me.places.claudeConfig, "{}");
    if (runsAgain) {
      me.answers.push("Install");
      await install(me.terminal, me.computer);
    }
    me.answers.push("Remove");
    await undo(me.terminal, me.computer);
    assert.deepEqual((await settingsOf(me.places.claudeConfig)).mcpServers.kavach, own);
  }
});

test("a No to undo removes nothing", async (t) => {
  const me = await person(t);
  me.answers.push("recommended", "Keep");
  await install(me.terminal, me.computer);
  const settings = await readFile(me.places.claudeSettings, "utf8");
  assert.equal(await undo(me.terminal, me.computer), false);
  assert.equal(await readFile(me.places.claudeSettings, "utf8"), settings);
  assert.ok(existsSync(path.join(me.places.kavach, "server.mjs")));
});

test("what setup stops at, before it changes anything", async (t) => {
  const stops: [string, Partial<Computer>, RegExp][] = [
    ["an old Node", { node: "20.11.0" }, /Node 22/],
    ["no browser", { browsers: [] }, /Chrome or Brave/],
    ["an old browser, and how to update it", { browsers: [{ name: "Chrome", version: 120, profile: "", program: "" }] }, /Chrome 120 is too old.*140.*About Google Chrome/s],
    ["WSL without a browser", { isWsl: true, browsers: [] }, /WSL/],
  ];
  for (const [name, computer, words] of stops) {
    const me = await person(t, computer);
    assert.equal(await install(me.terminal, me.computer), false, name);
    assert.match(me.text(), words, name);
    assert.equal(existsSync(me.places.kavach), false, name);
  }
});

test("a folder called Kavach that setup didn't make is left alone", async (t) => {
  const me = await person(t);
  await mkdir(me.places.kavach);
  await writeFile(path.join(me.places.kavach, "holiday.jpg"), "a picture");
  assert.equal(await install(me.terminal, me.computer), false);
  assert.match(me.text(), /didn't make/);
  assert.deepEqual(await readdir(me.places.kavach), ["holiday.jpg"]);
});

test("damaged settings stop setup before any change", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t);
  await writeFile(me.places.claudeSettings, "{ oops");
  await assert.rejects(install(me.terminal, me.computer), /isn't valid JSON/);
  assert.equal(existsSync(me.places.kavach), false);
  assert.equal(await readFile(me.places.claudeSettings, "utf8"), "{ oops");
});

test("where there is no sandbox, it isn't offered, and the reason is said", async (t) => {
  if (!claude) return t.skip("Claude Code isn't installed here");
  const me = await person(t, { sandboxProblem: "The reason." });
  me.answers.push("details", "change nothing");
  await install(me.terminal, me.computer);
  assert.ok(!me.asked.flat().some((option) => /sandbox/i.test(option)));
  assert.match(me.text(), /The reason\./);
});

test("without Claude Code it still installs, and gives the config for other agents", async (t) => {
  const me = await person(t, { claude: null });
  me.answers.push("Install");
  assert.equal(await install(me.terminal, me.computer), true);
  assert.ok(!me.asked[0]!.some((option) => /rules/.test(option)));
  assert.match(me.text(), /Claude Code wasn't found/);
  assert.equal(await readFile(me.places.claudeSettings, "utf8"), userSettings);
  assert.ok(existsSync(path.join(me.places.kavach, "server.mjs")));
});

test("doctor finds what is wrong, and never shows the key", async (t) => {
  const me = await person(t);
  me.answers.push("recommended");
  await install(me.terminal, me.computer);
  await writeKey("a-secret-key");
  const look = async (computer = me.computer) => {
    const findings = await examine(computer, "connected");
    assert.ok(!JSON.stringify(findings).includes("a-secret-key"));
    return findings.filter(({ state }) => state === "problem").map(({ text }) => text).join("\n");
  };
  assert.equal(await look(), "");
  assert.match((await examine(me.computer, "wrong_key")).map(({ text }) => text).join("\n"), /pairing/i);
  for (const connection of ["no_key", "wrong_key", "nobody"] as const) { // what happened, and one thing to do
    const [problem] = (await examine(me.computer, connection)).filter(({ state }) => state === "problem");
    assert.equal(problem!.text.split(". ").length, 2, problem!.text);
  }

  await rm(path.join(me.places.kavach, "server.mjs"));
  assert.match(await look(), /server\.mjs|missing/);
  if (claude) {
    await writeFile(me.places.claudeConfig, "{}");
    assert.match(await look(), /Claude Code doesn't know Kavach/);
  }
});

test("the built program refuses to change anything for an agent, but doctor's help works", async (t) => {
  const me = await person(t);
  const env = { ...me.computer.env, HOME: me.places.home, USERPROFILE: me.places.home };
  const program = path.join(pack, "kavach.mjs");
  for (const command of ["setup", "undo"]) {
    const { code, output } = await run(process.execPath, [program, command], me.places.system, { env, input: "1\n" });
    assert.equal(code, 1);
    assert.match(output, /your own terminal/);
  }
  assert.equal(existsSync(me.places.kavach), false);
  const help = await run(process.execPath, [program], me.places.system, { env });
  for (const command of ["setup", "doctor", "undo"]) assert.ok(help.output.includes(command));
  assert.equal((await run(process.execPath, [program, "unlock"], me.places.system, { env })).code, 1);
});
