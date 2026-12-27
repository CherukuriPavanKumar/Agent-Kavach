// Kavach's MCP server. The agent starts it, and talks to it through stdin and stdout.
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { ExtensionLink } from "./link.ts";
import { createServer } from "./tools.ts";

const link = new ExtensionLink();
serveStdio(() => createServer(link));

// Stdin ends when the agent finishes. Without this, the open port would keep the server running,
// and the next agent session would be told that Kavach is busy.
process.stdin.once("end", async () => {
  await link.close();
  process.exit(0);
});
