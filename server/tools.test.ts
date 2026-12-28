import { test } from "node:test";
import assert from "node:assert/strict";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { ExtensionLink } from "./link.ts";
import { createServer } from "./tools.ts";

test("tells the agent to ask for forms when a task needs several", async () => {
  const [here, there] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await createServer({} as ExtensionLink).connect(there);
  await client.connect(here);
  const { tools } = await client.listTools();
  const { description, inputSchema } = tools.find(({ name }) => name === "request_pass")!;
  assert.match(client.getInstructions()!, /several forms, call request_pass first, with "forms": true/);
  assert.match(description!, /If the task needs several forms, set "forms" to true/);
  assert.match(JSON.stringify(inputSchema), /"forms"/);
  await client.close();
});
