import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { startSite } from "../site/server.ts";
import { startKavach } from "./harness.ts";

let kavach: Awaited<ReturnType<typeof startKavach>>;
let site: Awaited<ReturnType<typeof startSite>>;
let agent: Awaited<ReturnType<typeof kavach.startAgent>>;

test.beforeEach(async () => {
  site = await startSite();
  kavach = await startKavach();
  await kavach.pair();
  await kavach.unlock();
  agent = await kavach.startAgent();
});
test.afterEach(async () => {
  await agent?.close();
  await kavach?.close();
  await site?.close();
});

/** Checks which tabs show the test site. Playwright hears about a new tab a moment after Chrome opens it. */
async function expectTabs(...addresses: string[]) {
  const open = () => kavach.context.pages().map((page) => page.url()).filter((url) => url.startsWith("http://"));
  await expect.poll(open).toEqual(addresses);
}

test("offers exactly four tools", async () => {
  const { tools } = await agent.client.listTools();
  expect(tools.map((tool) => tool.name)).toEqual(["open_page", "read_page", "click", "fill"]);
  const instructions = agent.client.getInstructions()!;
  expect(instructions).toContain("{{vault:name.password}}");
  expect(instructions.split(/\s+/).length).toBeLessThan(120);
});

test("opens one tab and keeps using it", async () => {
  const orders = `${site.home}/orders`;
  expect(await agent.call("open_page", { address: site.home })).toEqual({ ok: true, tool: "open_page", address: `${site.home}/` });
  await expectTabs(`${site.home}/`);
  expect(await agent.call("open_page", { address: orders })).toEqual({ ok: true, tool: "open_page", address: orders });
  await expectTabs(orders);

  // The same page, at another place on it. Nothing loads, and it must not wait 15 seconds for that.
  const started = Date.now();
  expect(await agent.call("open_page", { address: `${orders}#last` })).toMatchObject({ ok: true });
  expect(Date.now() - started).toBeLessThan(5000);
  await expectTabs(`${orders}#last`);

  await kavach.context.pages().find((page) => page.url().startsWith(orders))!.close();
  expect(await agent.call("open_page", { address: site.home })).toMatchObject({ ok: true });
  await expectTabs(`${site.home}/`);
});

test("waits until the page has loaded", async () => {
  await agent.call("open_page", { address: site.home });
  await agent.call("open_page", { address: `${site.home}/slow` });
  await expectTabs(`${site.home}/slow`);
  const page = kavach.context.pages().find((page) => page.url().endsWith("/slow"))!;
  expect(await page.title()).toBe("Slow");
});

test("refuses other kinds of address, and the tools that have no page to use", async () => {
  expect(await agent.call("open_page", { address: "file:///etc/passwd" })).toEqual(refuse("bad_address"));
  expect(await agent.call("open_page", { address: `${site.home}/?e=[MY_EMAIL]` })).toEqual(refuse("bad_address"));
  expect(site.visits("/")).toBe(0);
  expect(await agent.call("read_page")).toEqual(refuse("no_page"));
  expect(await agent.call("click", { id: 1 })).toEqual(refuse("no_page"));
  expect(await agent.call("fill", { fields: [{ id: 1, value: "hi" }] })).toEqual(refuse("no_page"));
});

test("runs one request at a time, and never one cancelled while it waited", async () => {
  await agent.call("open_page", { address: site.home });
  const slow = agent.call("open_page", { address: `${site.home}/slow` });
  await expect.poll(() => site.visits("/slow")).toBe(1);

  const cancel = new AbortController();
  const cancelled = agent.call("open_page", { address: `${site.home}/orders` }, cancel.signal).catch(() => "cancelled");
  await new Promise((resolve) => setTimeout(resolve, 300)); // long enough to reach the extension
  expect(site.visits("/orders")).toBe(0); // still waiting for the slow page
  cancel.abort();
  expect(await cancelled).toBe("cancelled");

  expect(await slow).toMatchObject({ ok: true });
  expect(await agent.call("open_page", { address: site.home })).toMatchObject({ ok: true });
  expect(site.visits("/orders")).toBe(0);
});

test("a new agent session doesn't get the old one's tab, and neither does a new unlock", async () => {
  await agent.call("open_page", { address: site.home });
  expect(await agent.close()).toBe(0); // the server stops when its agent does, which frees the port

  agent = await kavach.startAgent();
  await agent.call("open_page", { address: `${site.home}/orders` });
  await expectTabs(`${site.home}/`, `${site.home}/orders`);

  const panel = await kavach.openPanel();
  await panel.getByRole("button", { name: "Lock now" }).click();
  await panel.close();
  expect(await agent.call("open_page", { address: site.home })).toEqual(refuse("locked"));
  await kavach.unlock();
  await agent.call("open_page", { address: `${site.home}/slow` });
  await expectTabs(`${site.home}/`, `${site.home}/orders`, `${site.home}/slow`);
});

test("the output is only MCP messages, and the log says nothing about pages", async () => {
  await agent.call("open_page", { address: `${site.home}/orders` });
  await agent.call("open_page", { address: "file:///secret-name" });
  for (const line of agent.rawOutput().trim().split("\n")) expect(JSON.parse(line).jsonrpc).toBe("2.0");
  const lines = agent.stderr().trim().split("\n");
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^\S+Z open_page ok$/);
  expect(lines[1]).toMatch(/^\S+Z open_page bad_address$/);
});
