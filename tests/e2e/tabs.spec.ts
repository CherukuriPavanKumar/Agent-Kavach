import { test, expect, type Page as BrowserPage } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill } = shared;
const switchTo = (id: number) => shared.agent.call("switch_tab", { id });
const pageAt = (path: string) => shared.kavach.context.pages().findLast((page) => new URL(page.url()).pathname === path)!; // the newest

/** What a person does: a real click in the browser, which opens a window. */
async function personOpens(from: BrowserPage, name: string): Promise<BrowserPage> {
  const [opened] = await Promise.all([shared.kavach.context.waitForEvent("page"), from.getByText(name).click()]);
  await opened.waitForLoadState();
  return opened;
}

test("a link for a new tab opens a Kavach tab, and the agent can go back", async () => {
  const { home } = shared.site;
  expect((await open("/tabs")).tabs).toBe(undefined); // nothing to choose from
  expect(await click("Orders in a new tab")).toMatchObject({ changed: true, newTab: { id: 2, from: 1 } });
  const orders = await read();
  expect(orders.title).toBe("Orders");
  expect(orders.tabs).toEqual([
    { id: 1, address: `${home}/tabs`, current: false },
    { id: 2, address: `${home}/orders?token=[HIDDEN]`, current: true },
  ]);
  expect(await switchTo(1)).toEqual({ ok: true, tool: "switch_tab", address: `${home}/tabs` });
  expect((await read()).title).toBe("Tabs");
  expect(await switchTo(2)).toEqual({ ok: true, tool: "switch_tab", address: `${home}/orders?token=[HIDDEN]` });

  // A link can also name its window. Each click then opens a new one, so that it's clear what happened.
  await switchTo(1);
  await read();
  expect(await click("Orders by name")).toMatchObject({ newTab: { id: 3, from: 1 } });
  await switchTo(1);
  expect(await click("Orders by name")).toMatchObject({ newTab: { id: 4, from: 1 } });
});

test("a new tab without a readable page isn't a dead end", async () => {
  await open("/tabs");
  const result = await click("A document");
  expect(result).toMatchObject({ newTab: { id: 2, from: 1 } });
  expect(await shared.agent.call("read_page")).toEqual(refuse("no_page"));
  await switchTo(1);
  expect((await read()).title).toBe("Tabs");
});

test("a form for a new tab stays in this one", async () => {
  await open("/tabs");
  expect(await click("Search")).toEqual({ ok: true, tool: "click", changed: true });
  const page = await read();
  expect(page.title).toBe("Orders");
  expect(page.tabs).toBe(undefined);
});

test("tabs you open yourself stay invisible", async () => {
  await open("/tabs");
  const own = await shared.kavach.context.newPage();
  await own.goto(`${shared.site.home}/tabs`);
  await personOpens(own, "Orders in a new tab");
  expect((await read()).tabs).toBe(undefined);
  for (let id = 2; id < 10; id++) expect(await switchTo(id)).toEqual(refuse("no_such_tab"));
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#held")).toBeHidden();
});

test("a window you open from the Kavach tab is yours until Done", async () => {
  await open("/tabs");
  expect(await click("Sign in with Other")).toMatchObject({ changed: false }); // Chrome blocks a script's pop-up here
  const panel = await shared.kavach.openPanel();
  const window = await personOpens(pageAt("/tabs"), "Sign in with Other");
  const help = await personOpens(window, "Help"); // and so is what you open from there
  const held = panel.locator("#held");
  await expect(held.locator("li")).toHaveCount(2);
  await expect(held).toContainText(shared.site.home);

  const page = await read();
  expect(page.title).toBe("Tabs");
  expect(page.tabs).toBe(undefined);
  for (let id = 2; id < 10; id++) expect(await switchTo(id)).toEqual(refuse("no_such_tab"));
  expect(shared.agent.rawOutput()).not.toContain("window");
  expect(shared.agent.rawOutput()).not.toContain("Words in the window");

  await help.close();
  await expect(held.locator("li")).toHaveCount(1);
  await held.getByRole("button", { name: "Done" }).click();
  await expect(held).toBeHidden();
  const released = await read();
  expect(released.title).toBe("Window");
  expect(released.tabs).toMatchObject([{ current: false }, { current: true }]);
});

test("a pop-up window is yours, even when the agent's click opens it", async () => {
  await open("/tabs");
  await pageAt("/tabs").mouse.click(300, 300); // for a few seconds after your click, Chrome lets the page open windows
  expect(await click("Sign in with Other")).toEqual({ ok: true, tool: "click", changed: false });
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#held li")).toHaveCount(1);
  const page = await read();
  expect(page.title).toBe("Tabs");
  expect(page.tabs).toBe(undefined);
});

test("a window you keep private can never be used", async () => {
  await open("/tabs");
  const panel = await shared.kavach.openPanel();
  const window = await personOpens(pageAt("/tabs"), "Sign in with Other");
  await panel.getByRole("button", { name: "Keep it private" }).click();
  await expect(panel.locator("#held")).toBeHidden();
  await personOpens(window, "Help"); // nor anything opened from it
  await panel.waitForTimeout(1500);
  await expect(panel.locator("#held")).toBeHidden();
  expect((await read()).tabs).toBe(undefined);
  for (let id = 2; id < 10; id++) expect(await switchTo(id)).toEqual(refuse("no_such_tab"));
});

test("a page can't release a window", async () => {
  await open("/tabs");
  const panel = await shared.kavach.openPanel();
  await personOpens(pageAt("/tabs"), "Sign in with Other");
  await expect(panel.locator("#held li")).toHaveCount(1);
  await panel.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "http://localhost/*" });
    await chrome.scripting.executeScript({
      target: { tabId: tab!.id! },
      func: () => [1, 2, 3].map((id) => void chrome.runtime.sendMessage({ do: "release_tab", id, forAgent: true }).catch(() => null)),
    });
  });
  await panel.waitForTimeout(500);
  await expect(panel.locator("#held li")).toHaveCount(1);
  expect((await read()).tabs).toBe(undefined);
});

test("when a window or tab closes, the agent goes on where it was opened", async () => {
  await open("/tabs");
  const panel = await shared.kavach.openPanel();
  const window = await personOpens(pageAt("/tabs"), "Sign in with Other");
  await expect(panel.locator("#held li")).toHaveCount(1);
  const closed = window.waitForEvent("close");
  await window.getByText("Finish").click().catch(() => {}); // it closes itself, sometimes before the click is reported
  await closed;
  await expect(panel.locator("#held")).toBeHidden();
  expect((await read()).title).toBe("Tabs");

  await click("Orders in a new tab");
  await pageAt("/orders").close();
  const page = await read();
  expect(page.title).toBe("Tabs");
  expect(page.tabs).toBe(undefined);
  await pageAt("/tabs").close();
  expect(await shared.agent.call("read_page")).toEqual(refuse("no_page"));
  expect(await switchTo(1)).toEqual(refuse("no_such_tab"));
});

test("a lock and a new agent session forget every tab", async () => {
  await open("/tabs");
  await click("Orders in a new tab");
  await shared.kavach.ask({ do: "lock" });
  await shared.kavach.unlock();
  expect(await switchTo(1)).toEqual(refuse("no_such_tab"));
  expect(await shared.agent.call("read_page")).toEqual(refuse("no_page"));
  await open("/tabs");
  await click("Orders in a new tab");
  expect((await read()).tabs!.map(({ id }) => id)).toEqual([3, 4]); // a number never means another tab

  await switchTo(3);
  const panel = await shared.kavach.openPanel();
  await personOpens(pageAt("/tabs"), "Sign in with Other");
  await expect(panel.locator("#held li")).toHaveCount(1);
  await panel.getByRole("button", { name: "Lock now" }).click();
  await expect(panel.locator("#held")).toBeHidden(); // it is yours alone now
  await panel.close();
  await shared.kavach.unlock();

  await shared.agent.close();
  shared.agent = await shared.kavach.startAgent();
  for (const id of [1, 2, 3, 4]) expect(await switchTo(id)).toEqual(refuse("no_such_tab"));
});

test("a click still works in a tab that isn't in front", async () => {
  await open("/tabs");
  await click("Orders in a new tab");
  await switchTo(1);
  await read();
  await shared.kavach.context.newPage(); // you go on in a tab of your own
  expect(await fill({ Find: "kettle" })).toMatchObject({ ok: true });
  expect(await click("Search")).toMatchObject({ ok: true, changed: true });
});
