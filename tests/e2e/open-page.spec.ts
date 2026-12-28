import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { shareKavach } from "./shared.ts";

const shared = shareKavach();

/** Checks which tabs show the test shared.site. Playwright hears about a new tab a moment after Chrome opens it. */
async function expectTabs(...addresses: string[]) {
  const open = () => shared.kavach.context.pages().map((page) => page.url()).filter((url) => url.startsWith("http://"));
  await expect.poll(open).toEqual(addresses);
}

test("offers exactly these tools", async () => {
  const { tools } = await shared.agent.client.listTools();
  expect(tools.map((tool) => tool.name)).toEqual(["open_page", "read_page", "click", "fill", "press_enter", "switch_tab", "request_pass", "hand_over"]);
  const instructions = shared.agent.client.getInstructions()!;
  expect(instructions).toContain("{{vault:name.password}}");
  expect(instructions).toContain("hand_over");
  expect(instructions.split(/\s+/).length).toBeLessThan(120);
});

test("the agent is told when it needs no pass, and not to ask for a second one", async () => {
  const { tools } = await shared.agent.client.listTools();
  const pass = tools.find(({ name }) => name === "request_pass")!.description!;
  expect(pass).toContain("only when the task needs several steps that Kavach would ask about");
  expect(pass).toContain("Then call it before you start");
  expect(pass).toContain("Not for searching, reading or a single login");
  expect(pass).toContain("Kavach asks the user about only that"); // during a pass
  expect(shared.agent.client.getInstructions()).toContain('For tasks with several forms, call request_pass first, with "forms": true. Don\'t for searches or logins.');
  // After a pass has ended, a new one isn't the only way to go on.
  expect(refuse("pass_ended").message).toContain("Continue without a pass");
});

test("opens one tab and keeps using it", async () => {
  const orders = `${shared.site.home}/orders`;
  expect(await shared.agent.call("open_page", { address: shared.site.home })).toEqual({ ok: true, tool: "open_page", address: `${shared.site.home}/` });
  await expectTabs(`${shared.site.home}/`);
  expect(await shared.agent.call("open_page", { address: orders })).toEqual({ ok: true, tool: "open_page", address: orders });
  await expectTabs(orders);

  // The same page, at another place on it. Nothing loads, and it must not wait 15 seconds for that.
  const started = Date.now();
  expect(await shared.agent.call("open_page", { address: `${orders}#last` })).toMatchObject({ ok: true });
  expect(Date.now() - started).toBeLessThan(5000);
  await expectTabs(`${orders}#last`);

  await shared.kavach.context.pages().find((page) => page.url().startsWith(orders))!.close();
  expect(await shared.agent.call("open_page", { address: shared.site.home })).toMatchObject({ ok: true });
  await expectTabs(`${shared.site.home}/`);
});

test("waits until the page has loaded", async () => {
  await shared.agent.call("open_page", { address: shared.site.home });
  await shared.agent.call("open_page", { address: `${shared.site.home}/slow` });
  await expectTabs(`${shared.site.home}/slow`);
  const page = shared.kavach.context.pages().find((page) => page.url().endsWith("/slow"))!;
  expect(await page.title()).toBe("Slow");
});

test("refuses other kinds of address, and the tools that have no page to use", async () => {
  expect(await shared.agent.call("open_page", { address: "file:///etc/passwd" })).toEqual(refuse("bad_address"));
  expect(await shared.agent.call("open_page", { address: `${shared.site.home}/?e=[MY_EMAIL]` })).toEqual(refuse("bad_address"));
  expect(shared.site.visits("/")).toBe(0);
  expect(await shared.agent.call("read_page")).toEqual(refuse("no_page"));
  expect(await shared.agent.call("click", { id: 1 })).toEqual(refuse("no_page"));
  expect(await shared.agent.call("fill", { fields: [{ id: 1, value: "hi" }] })).toEqual(refuse("no_page"));
});

test("runs one request at a time, and never one cancelled while it waited", async () => {
  await shared.agent.call("open_page", { address: shared.site.home });
  const slow = shared.agent.call("open_page", { address: `${shared.site.home}/slow` });
  await expect.poll(() => shared.site.visits("/slow")).toBe(1);

  const cancel = new AbortController();
  const cancelled = shared.agent.call("open_page", { address: `${shared.site.home}/orders` }, cancel.signal).catch(() => "cancelled");
  await new Promise((resolve) => setTimeout(resolve, 300)); // long enough to reach the extension
  expect(shared.site.visits("/orders")).toBe(0); // still waiting for the slow page
  cancel.abort();
  expect(await cancelled).toBe("cancelled");

  expect(await slow).toMatchObject({ ok: true });
  expect(await shared.agent.call("open_page", { address: shared.site.home })).toMatchObject({ ok: true });
  expect(shared.site.visits("/orders")).toBe(0);
});

test("a new agent session doesn't get the old one's tab, and neither does a new unlock", async () => {
  await shared.agent.call("open_page", { address: shared.site.home });
  expect(await shared.agent.close()).toBe(0); // the server stops when its agent does, which frees the port

  shared.agent = await shared.kavach.startAgent();
  await shared.agent.call("open_page", { address: `${shared.site.home}/orders` });
  await expectTabs(`${shared.site.home}/`, `${shared.site.home}/orders`);

  const panel = await shared.kavach.openPanel();
  await panel.getByRole("button", { name: "Lock now" }).click();
  await panel.close();
  expect(await shared.agent.call("open_page", { address: shared.site.home })).toEqual(refuse("locked"));
  await shared.kavach.unlock();
  await shared.agent.call("open_page", { address: `${shared.site.home}/slow` });
  await expectTabs(`${shared.site.home}/`, `${shared.site.home}/orders`, `${shared.site.home}/slow`);
});

test("the output is only MCP messages, and the log says nothing about pages", async () => {
  await shared.agent.call("open_page", { address: `${shared.site.home}/orders` });
  await shared.agent.call("open_page", { address: "file:///secret-name" });
  for (const line of shared.agent.rawOutput().trim().split("\n")) expect(JSON.parse(line).jsonrpc).toBe("2.0");
  const lines = shared.agent.stderr().trim().split("\n");
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^\S+Z open_page ok$/);
  expect(lines[1]).toMatch(/^\S+Z open_page bad_address$/);
});

test("locking while a page is loading gives the agent nothing, and leaves nothing behind", async () => {
  const slow = shared.agent.call("open_page", { address: `${shared.site.home}/slow` });
  await expect.poll(() => shared.site.visits("/slow")).toBe(1);
  await shared.kavach.ask({ do: "lock" });
  expect(await slow).toEqual(refuse("locked"));
  const panel = await shared.kavach.openPanel();
  expect(await panel.evaluate(() => chrome.storage.session.get())).toEqual({ lastSession: expect.any(String) });
});
