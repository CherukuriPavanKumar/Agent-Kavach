import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { findBrowsers } from "./browsers.ts";
import { findPlaces } from "./places.ts";
import { commandFor, findProgram, run } from "./programs.ts";
import { sandboxProblem } from "./sandbox.ts";
import { isWsl } from "./wsl.ts";

const onWindows = process.platform === "win32";
const here = findPlaces({ platform: process.platform, env: process.env, home: tmpdir() })!;

async function folder(t: TestContext) {
  const made = await mkdtemp(path.join(tmpdir(), "kavach programs ")); // a space, as in many Windows names
  t.after(() => rm(made, { recursive: true }));
  return made;
}

test("a program is found in PATH", async (t) => {
  const bin = await folder(t);
  const name = onWindows ? "claude.cmd" : "claude";
  await writeFile(path.join(bin, name), "");
  await chmod(path.join(bin, name), 0o755);
  assert.equal(await findProgram("claude", here, { PATH: [path.join(bin, "missing"), bin].join(path.delimiter) }), path.join(bin, name));
  assert.equal(await findProgram("claude", here, { PATH: path.join(bin, "missing") }), null);
});

test("Claude Code is also found where its installer puts it", async (t) => {
  const home = await folder(t);
  const file = path.join(home, ".local", "bin", onWindows ? "claude.exe" : "claude");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, "");
  await chmod(file, 0o755);
  assert.equal(await findProgram("claude", { ...here, home }, { PATH: "" }), file);
});

test("on Windows, a .cmd file goes through cmd.exe, with every word in quotes", () => {
  assert.deepEqual(commandFor("C:\\npm\\claude.exe", ["mcp", "add"], "windows"), { file: "C:\\npm\\claude.exe", args: ["mcp", "add"], verbatim: false });
  assert.deepEqual(commandFor("C:\\Jo Smith\\claude.cmd", ["add", "C:\\a & b\\x.mjs"], "windows"), {
    file: "cmd.exe",
    args: ["/d", "/s", "/c", '""C:\\Jo Smith\\claude.cmd" "add" "C:\\a & b\\x.mjs""'],
    verbatim: true,
  });
  for (const bad of ['a"b', "%PATH%", "a\nb"]) assert.throws(() => commandFor("claude.cmd", [bad], "windows"), /can't be passed/);
  assert.deepEqual(commandFor("/usr/bin/claude", ["add"], "linux"), { file: "/usr/bin/claude", args: ["add"], verbatim: false });
});

test("a program gets exactly the words it was given", async (t) => {
  const bin = await folder(t);
  await writeFile(path.join(bin, "show.mjs"), "console.log(JSON.stringify(process.argv.slice(2)))");
  const words = ["mcp", "--", path.join(bin, "a & b (c)", "server.mjs")];
  const file = path.join(bin, onWindows ? "show.cmd" : "show");
  const script = onWindows ? `@"${process.execPath}" "%~dp0show.mjs" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${bin}/show.mjs" "$@"\n`;
  await writeFile(file, script);
  await chmod(file, 0o755);
  const { code, output } = await run(file, words, here.system);
  assert.deepEqual([code, JSON.parse(output)], [0, words]);
});

test("a program that fails, hangs or doesn't exist is reported, not thrown", async () => {
  assert.deepEqual(await run(process.execPath, ["-e", "console.log('why'); process.exit(3)"], here.system), { code: 3, output: "why\n" });
  assert.equal((await run(process.execPath, ["-e", "setInterval(() => {}, 1000)"], here.system, { timeoutMs: 300 })).code, null);
  assert.equal((await run(path.join(tmpdir(), "no-such-program"), [], here.system)).code, null);
});

test("Windows browsers are recognised by their version folder, and never started", async (t) => {
  const programs = await folder(t);
  const chrome = path.join(programs, "Google", "Chrome", "Application");
  for (const version of ["158.0.8127.36", "99.0.1.2", "SetupMetrics"]) await mkdir(path.join(chrome, version), { recursive: true });
  await writeFile(path.join(chrome, "chrome.exe"), "not a program: starting it would fail");
  const places = findPlaces({ platform: "win32", env: { LOCALAPPDATA: "C:\\L" }, home: "C:\\Users\\jo" })!;
  assert.deepEqual(await findBrowsers(places, { ProgramFiles: programs }), [{ name: "Chrome", version: 158, profile: "C:\\L\\Google\\Chrome", program: path.join(chrome, "chrome.exe") }]);
  assert.deepEqual(await findBrowsers(places, { ProgramFiles: path.join(programs, "none") }), []);
});

test("the browsers of this computer", async (t) => {
  const browsers = await findBrowsers(here, process.env);
  if (!process.env.KAVACH_TEST_ALL && browsers.length === 0) return t.skip("there is no Chrome or Brave here");
  assert.ok(browsers.some(({ version }) => version !== null && version >= 140), JSON.stringify(browsers)); // GitHub's computers have Chrome
});

test("Claude Code in WSL is noticed", () => {
  assert.equal(isWsl("linux", { WSL_DISTRO_NAME: "Ubuntu" }, "6.6.0"), true);
  assert.equal(isWsl("linux", {}, "6.6.87.2-microsoft-standard-WSL2"), true);
  assert.equal(isWsl("linux", {}, "7.3.10-300.fc45.x86_64"), false);
  assert.equal(isWsl("win32", { WSL_DISTRO_NAME: "Ubuntu" }, "10.0"), false);
});

test("why the sandbox can't be offered", async (t) => {
  assert.match((await sandboxProblem("windows", {}))!, /Windows/);
  assert.equal(await sandboxProblem("mac", {}), null);
  if (process.platform !== "linux") return;
  const bin = await folder(t);
  assert.match((await sandboxProblem("linux", { PATH: bin }))!, /bubblewrap and socat/);
  await writeFile(path.join(bin, "socat"), "", { mode: 0o755 });
  assert.match((await sandboxProblem("linux", { PATH: bin }))!, /needs bubblewrap,/);
  await writeFile(path.join(bin, "bwrap"), "#!/bin/sh\nexit 1\n", { mode: 0o755 }); // as under Ubuntu's AppArmor
  assert.match((await sandboxProblem("linux", { PATH: bin }))!, /can't start/);
});
