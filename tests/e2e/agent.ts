// A stand-in for Claude Code: starts the real server as its own program and talks MCP to it.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { Client, type JSONRPCMessage, type Transport } from "@modelcontextprotocol/client";
import { toolResultSchema, type ToolResult } from "../../shared/messages.ts";

export async function startServer(env: { KAVACH_HOME: string; KAVACH_PORT: string }, program = "server/main.ts") {
  const server = spawn(process.execPath, [program], { env: { ...process.env, ...env } });
  let stdout = "";
  let stderr = "";
  server.stdout.on("data", (data) => (stdout += data));
  server.stderr.on("data", (data) => (stderr += data));

  // The library's own transport hides the raw output, which the tests need to search.
  const transport: Transport = {
    async start() {
      createInterface({ input: server.stdout }).on("line", (line) => transport.onmessage?.(JSON.parse(line)));
    },
    async send(message: JSONRPCMessage) {
      server.stdin.write(`${JSON.stringify(message)}\n`);
    },
    async close() {
      server.stdin.end(); // how an agent says it is finished
      transport.onclose?.();
    },
  };
  const client = new Client({ name: "kavach-test", version: "1.0.0" });
  await client.connect(transport);

  return {
    client,
    rawOutput: () => stdout,
    stderr: () => stderr,

    async call(name: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<ToolResult> {
      const { content, isError } = await client.callTool({ name, arguments: args }, { signal });
      const [item] = content;
      if (content.length !== 1 || item?.type !== "text") throw new Error("Expected one text item");
      const result = toolResultSchema.parse(JSON.parse(item.text));
      if (result.ok === (isError ?? false)) throw new Error("isError doesn't match the result");
      return result;
    },

    /** Finishes the session. Gives the server's exit code, or fails if it is still running after 3 seconds. */
    async close(): Promise<number | null> {
      if (server.exitCode !== null) return server.exitCode;
      const exited = once(server, "exit", { signal: AbortSignal.timeout(3000) });
      try {
        await client.close();
        const [code] = await exited;
        return code as number | null;
      } finally {
        server.kill(); // does nothing if it has already stopped
      }
    },
  };
}
