// What "npm run try" says at the end. The panel's advice is for a real setup, so a trial has to overrule it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tryMessage } from "../scripts/try-message.ts";

const message = tryMessage({ settings: "/a folder/claude.json", folder: "/a folder" });

test("a trial says not to follow the panel's advice, in the panel's own words", async () => {
  const panel = await readFile(path.resolve(import.meta.dirname, "../extension/panel/panel.html"), "utf8");
  const heading = /<section id="next"[\s\S]*?<h2>(.+?)<\/h2>/.exec(panel)?.[1];
  assert.ok(heading);
  assert.ok(message.includes(`"${heading}"`), message);
  assert.match(message, /don't/i);
});

test("a trial gives the command that starts Claude Code with only the trial's Kavach", () => {
  assert.ok(message.includes('claude --strict-mcp-config --mcp-config "/a folder/claude.json"'), message);
});
