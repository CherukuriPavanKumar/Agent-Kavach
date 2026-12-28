import { test } from "node:test";
import assert from "node:assert/strict";
import { findPlaces, ruleFor } from "./places.ts";

const linux = findPlaces({ platform: "linux", env: {}, home: "/home/jo" })!;
const mac = findPlaces({ platform: "darwin", env: {}, home: "/Users/jo" })!;
const windowsEnv = { LOCALAPPDATA: "C:\\Users\\Jo Smith\\AppData\\Local" };
const windows = findPlaces({ platform: "win32", env: windowsEnv, home: "C:\\Users\\Jo Smith" })!;

test("Linux folders", () => {
  assert.deepEqual(linux, {
    system: "linux",
    home: "/home/jo",
    kavach: "/home/jo/Kavach",
    keyFolder: "/home/jo/.config/kavach",
    claudeSettings: "/home/jo/.claude/settings.json",
    claudeConfig: "/home/jo/.claude.json",
    profiles: { Chrome: "/home/jo/.config/google-chrome", Brave: "/home/jo/.config/BraveSoftware" },
  });
});

test("macOS folders", () => {
  assert.equal(mac.kavach, "/Users/jo/Kavach");
  assert.deepEqual(mac.profiles, {
    Chrome: "/Users/jo/Library/Application Support/Google/Chrome",
    Brave: "/Users/jo/Library/Application Support/BraveSoftware",
  });
});

test("Windows folders", () => {
  assert.equal(windows.kavach, "C:\\Users\\Jo Smith\\Kavach");
  assert.equal(windows.keyFolder, "C:\\Users\\Jo Smith\\.config\\kavach");
  assert.equal(windows.claudeSettings, "C:\\Users\\Jo Smith\\.claude\\settings.json");
  assert.equal(windows.profiles.Chrome, "C:\\Users\\Jo Smith\\AppData\\Local\\Google\\Chrome");
});

test("folders that the user moved are followed", () => {
  const moved = (env: NodeJS.ProcessEnv) => findPlaces({ platform: "linux", env, home: "/home/jo" })!;
  assert.equal(moved({ XDG_CONFIG_HOME: "/data/config" }).profiles.Chrome, "/data/config/google-chrome");
  assert.equal(moved({ XDG_CONFIG_HOME: "/data/config" }).keyFolder, "/home/jo/.config/kavach"); // the server doesn't look there
  assert.equal(moved({ CHROME_CONFIG_HOME: "/c", XDG_CONFIG_HOME: "/x" }).profiles.Chrome, "/c/google-chrome");
  const claude = moved({ CLAUDE_CONFIG_DIR: "/home/jo/work-claude" });
  assert.equal(claude.claudeSettings, "/home/jo/work-claude/settings.json");
  assert.equal(claude.claudeConfig, "/home/jo/work-claude/.claude.json");
});

test("a variable that is set but empty counts as not set", () => {
  const env = { CLAUDE_CONFIG_DIR: "", KAVACH_HOME: "", CHROME_CONFIG_HOME: "", XDG_CONFIG_HOME: "" };
  assert.deepEqual(findPlaces({ platform: "linux", env, home: "/home/jo" }), linux);
  assert.deepEqual(findPlaces({ platform: "win32", env: { LOCALAPPDATA: "" }, home: "C:\\Users\\Jo Smith" }), windows);
});

test("other systems aren't supported", () => {
  assert.equal(findPlaces({ platform: "freebsd", env: {}, home: "/home/jo" }), null);
});

test("a folder in Claude Code's rules", () => {
  assert.equal(ruleFor(linux.profiles.Chrome, linux), "~/.config/google-chrome/**");
  assert.equal(ruleFor("/data/config/google-chrome", linux), "//data/config/google-chrome/**"); // two slashes: from the root
  assert.equal(ruleFor(mac.profiles.Chrome, mac), "~/Library/Application Support/Google/Chrome/**");
  assert.equal(ruleFor(windows.profiles.Chrome, windows), "~/AppData/Local/Google/Chrome/**");
  assert.equal(ruleFor("D:\\Chrome", windows), "//d/Chrome/**");
});
