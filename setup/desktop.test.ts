// The clipboard and the browser window. The programs here are small stand-ins that write down what they were given,
// so that no test touches the user's own clipboard or browser.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser } from "./browsers.ts";
import { copyText, isRunning, openExtensionsPage } from "./desktop.ts";
import { findPlaces } from "./places.ts";

const onWindows = process.platform === "win32";
const skip = onWindows && "the stand-ins are shell scripts";
const folderToCopy = "/home/jo é/Kavach/extension";

async function desk(t: TestContext) {
  const home = await mkdtemp(path.join(tmpdir(), "kavach desktop "));
  t.after(() => rm(home, { recursive: true, force: true }));
  const bin = path.join(home, "bin");
  await mkdir(bin);
  const env = { PATH: `${bin}:/usr/bin:/bin`, DISPLAY: ":9", WAYLAND_DISPLAY: "" };
  const seen = path.join(home, "seen");
  /** A program that notes its words and its input, does "then", and ends. */
  const add = (name: string, then = "exit 0") => writeFile(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${seen}"\n${then}\n`, { mode: 0o755 });
  return { home, bin, env, add, seen: () => readFile(seen, "utf8").catch(() => "") };
}

test("the path is copied with the program that this desktop has", { skip }, async (t) => {
  const cases = [
    ["linux", { WAYLAND_DISPLAY: "wayland-0" }, "wl-copy"],
    ["linux", {}, "xclip"],
    ["mac", {}, "pbcopy"],
  ] as const;
  for (const [system, more, program] of cases) {
    const { home, bin, env, add } = await desk(t);
    await add(program, `cat > "${home}/copied"`);
    assert.equal(await copyText(folderToCopy, { system, home }, { ...env, PATH: `${bin}:/bin`, ...more }), true, program);
    assert.equal(await readFile(path.join(home, "copied"), "utf8"), folderToCopy);
  }
});

test("a copy that didn't work isn't called copied", { skip }, async (t) => {
  const { home, bin, env, add } = await desk(t);
  const only = { ...env, PATH: bin };
  assert.equal(await copyText("x", { system: "linux", home }, only), false); // there is no such program
  await add("xclip", "exit 1");
  assert.equal(await copyText("x", { system: "linux", home }, only), false);
  await add("xsel");
  assert.equal(await copyText("x", { system: "linux", home }, only), true); // the next one is tried
  assert.equal(await copyText("x", { system: "linux", home }, { ...only, DISPLAY: "" }), false); // there is no desktop
});

// wl-copy and xclip stay behind to serve what they copied, so waiting for them would take forever.
test("a program that stays behind doesn't keep setup waiting", { skip }, async (t) => {
  const { home, env, add } = await desk(t);
  await add("xclip", "sleep 20 &\nexit 0");
  const started = Date.now();
  assert.equal(await copyText("x", { system: "linux", home }, env), true);
  assert.ok(Date.now() - started < 5000);
});

test("a Mac opens the extensions page, and other systems only an empty tab", { skip }, async (t) => {
  const { home, bin, env, add, seen } = await desk(t);
  await add("open");
  await add("google-chrome");
  await add("brave-browser", "sleep 20"); // a browser that wasn't running yet stays
  await add("broken", "exit 1");
  const browser = (name: Browser["name"], program: string): Browser => ({ name, version: 158, profile: "", program: path.join(bin, program) });
  assert.equal(await openExtensionsPage(browser("Chrome", "google-chrome"), { system: "mac", home }, env), "page");
  assert.equal(await openExtensionsPage(browser("Chrome", "google-chrome"), { system: "linux", home }, env), "tab");
  assert.equal(await openExtensionsPage(browser("Brave", "brave-browser"), { system: "linux", home }, env), "tab");
  assert.equal(await openExtensionsPage(browser("Chrome", "broken"), { system: "linux", home }, env), "nothing");
  assert.equal(await openExtensionsPage(browser("Chrome", "missing"), { system: "linux", home }, env), "nothing");
  assert.equal(await seen(), "open -a Google Chrome chrome://extensions\ngoogle-chrome chrome://extensions\nbrave-browser brave://extensions\nbroken chrome://extensions\n");
});

test("a closed browser is noticed by its lock", { skip }, async (t) => {
  const { home } = await desk(t);
  const places = findPlaces({ platform: "linux", env: {}, home })!;
  const chrome: Browser = { name: "Chrome", version: 158, profile: places.profiles.Chrome, program: "" };
  const brave: Browser = { ...chrome, name: "Brave", profile: places.profiles.Brave };
  await mkdir(chrome.profile, { recursive: true });
  await mkdir(path.join(brave.profile, "Brave-Browser"), { recursive: true });
  assert.equal(await isRunning(chrome, "linux"), false);
  await symlink(`computer-${process.pid}`, path.join(chrome.profile, "SingletonLock"));
  await symlink("computer-99999999", path.join(brave.profile, "Brave-Browser", "SingletonLock")); // left by a crash
  assert.equal(await isRunning(chrome, "linux"), true);
  assert.equal(await isRunning(brave, "linux"), false);
});

test("a closed browser is noticed on Windows too", async (t) => {
  const { home } = await desk(t);
  const browser: Browser = { name: "Chrome", version: 158, profile: home, program: "" };
  assert.equal(await isRunning(browser, "windows"), false);
  await mkdir(path.join(home, "User Data"));
  await writeFile(path.join(home, "User Data", "lockfile"), "");
  assert.equal(await isRunning(browser, "windows"), true);
});
