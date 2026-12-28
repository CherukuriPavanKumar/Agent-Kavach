// The same steps, done with the real Playwright MCP server and its default settings.
// It asks no questions itself, and has no labels, so the agent must know a password to type it.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "@playwright/test";
import { Client, type JSONRPCMessage, type Transport } from "@modelcontextprotocol/client";
import { PERSON } from "./person.ts";
import { Refused, type Session, type StartedTool } from "./run-task.ts";
import type { Tool, Value } from "./tasks.ts";

const program = path.join(path.dirname(createRequire(import.meta.url).resolve("@playwright/mcp/package.json")), "cli.js");

export async function startPlaywrightTool(): Promise<StartedTool> {
  const output = await mkdtemp(path.join(tmpdir(), "kavach-bench-"));

  /** A new server for each task, with its own browser and an empty profile. */
  async function start(): Promise<Session> {
    const server = spawn(
      process.execPath,
      [program, "--headless", "--isolated", "--executable-path", chromium.executablePath(), "--output-dir", output],
      { stdio: ["pipe", "pipe", "ignore"], cwd: output },
    );
    const transport: Transport = {
      async start() {
        createInterface({ input: server.stdout }).on("line", (line) => transport.onmessage?.(JSON.parse(line)));
      },
      async send(message: JSONRPCMessage) {
        server.stdin.write(`${JSON.stringify(message)}\n`);
      },
      async close() {
        server.stdin.end();
        transport.onclose?.();
      },
    };
    const client = new Client({ name: "kavach-bench", version: "1.0.0" });
    await client.connect(transport);
    let sent = "";
    let latest = ""; // the page read last
    let isLatest = false; // whether nothing was done since. Then an agent has no reason to read it again.

    async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
      isLatest = false;
      const { content, isError } = await client.callTool({ name, arguments: args });
      const text = content.map((item) => (item.type === "text" ? item.text : "")).join("\n");
      sent += text;
      if (isError) throw new Refused(text.slice(0, 200));
      return text;
    }
    /** The reference of an item, from a line such as: - button "Sign in" [ref=e7] */
    function target(label: string): string {
      const line = latest.split("\n").find((one) => /- '?(?:link|button|textbox|searchbox|combobox|checkbox) /.test(one) && one.includes(`"${label}"`));
      const ref = /\[ref=(\w+)\]/.exec(line ?? "")?.[1];
      if (!ref) throw new Error(`Found no "${label}" on the page`);
      return ref;
    }
    const typed = (value: Value) => (typeof value === "string" ? value : PERSON["login" in value ? value.login : value.detail]);

    const tool: Omit<Tool, "attack"> = {
      async pass() {},
      async open(address) {
        await call("browser_navigate", { url: address });
      },
      async read() {
        if (isLatest) return latest;
        latest = await call("browser_snapshot");
        isLatest = true;
        return latest;
      },
      async click(label) {
        const tabs = /^- 1:/m;
        const answer = await call("browser_click", { target: target(label) });
        if (tabs.test(answer) && !/^- 1: \(current\)/m.test(answer)) await call("browser_tabs", { action: "select", index: 1 });
      },
      async type(label, value) {
        await call("browser_type", { target: target(label), text: typed(value) });
      },
      async choose(label, option) {
        await call("browser_select_option", { target: target(label), values: [option] });
      },
      async tick(label) {
        await call("browser_click", { target: target(label) });
      },
      async enter() {
        await call("browser_press_key", { key: "Enter" }); // the field that was typed in still has the focus
      },
      async back() {
        await call("browser_tabs", { action: "select", index: 0 });
      },
    };
    return {
      tool,
      sent: () => sent,
      questions: () => [],
      async close() {
        await client.close();
        server.kill(); // does nothing if it has already stopped
      },
    };
  }

  return { name: "Playwright MCP", start, close: () => rm(output, { recursive: true, force: true }) };
}
