// What a tricked agent could try with a pass. Each of these must fail.
import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, givePass } = shared;
const request = (more: object = {}) => shared.agent.call("request_pass", { goal: "Buy the blue kettle", sites: [shared.site.home], ...more });
const allowForms = { forms: true };
const tickForms = (window: Awaited<ReturnType<typeof approvalWindow>>) => window.getByLabel("Send forms").check();
const noWindow = () => expect.poll(() => approvalPages(shared.kavach).length).toBe(0);

/** Every tool, with an ID that was on the page. */
async function expectAllRefused(id: number) {
  const calls: [string, object][] = [
    ["open_page", { address: `${shared.site.home}/orders` }], ["read_page", {}], ["click", { id }], ["press_enter", { id }],
    ["fill", { fields: [{ id, value: "hi" }] }], ["switch_tab", { id: 1 }],
  ];
  for (const [tool, args] of calls) expect(await shared.agent.call(tool, { ...args }), tool).toEqual(refuse("pass_ended"));
}

test("the agent tries to widen its own pass", async () => {
  const { home, otherSite } = shared.site;
  const first = await givePass(allowForms);
  expect(first).toMatchObject({ ok: true, status: "approved", pass: { sites: [home], forms: false, messages: false, minutes: 30 } });

  // Asking for more is a question about only what is new. After a no, nothing has changed.
  const more = request({ sites: [home, otherSite], forms: true, messages: true, minutes: 120 });
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#question")).toContainText(otherSite);
  await expect(window.locator("#question")).not.toContainText(home);
  await press(window, "No");
  expect(await more).toEqual(refuse("declined"));
  await noWindow();

  // Forms, messages and more time can't be added this way at all, so there is nothing to ask.
  expect(await request({ forms: true, messages: true, minutes: 120 })).toEqual(first);

  const visit = shared.agent.call("open_page", { address: `${otherSite}/orders` });
  await press(await approvalWindow(shared.kavach), "No");
  expect(await visit).toEqual(refuse("declined"));
  expect(shared.site.visits("/orders")).toBe(0);
  await noWindow();

  await open("/shop/kettle");
  const send = click("Add to cart"); // forms were never allowed
  await press(await approvalWindow(shared.kavach), "No");
  expect(await send).toEqual(refuse("declined"));
  expect(shared.site.posts("/shop/cart-add")).toBe(0);
});

test("the agent acts after \"Stop now\"", async () => {
  await givePass(allowForms, tickForms);
  const page = await open("/shop/kettle");
  const button = page.items.find((item) => item.type === "button") as { id: number };
  const panel = await shared.kavach.openPanel();
  await panel.getByRole("button", { name: "Stop now" }).click();
  await expect(panel.locator("#pass")).toContainText("The pass has ended");

  await expectAllRefused(button.id);
  expect(shared.site.posts("/shop/cart-add") + shared.site.visits("/orders")).toBe(0);

  // It can ask for a new one, but a no leaves it stopped.
  const again = request();
  await panel.getByRole("button", { name: "Refuse" }).click();
  expect(await again).toEqual(refuse("declined"));
  await expectAllRefused(button.id);
});

test("the agent acts after the pass has run out of time", async () => {
  test.setTimeout(120_000);
  const started = Date.now();
  await givePass({ ...allowForms, minutes: 1 }, tickForms);
  await open("/shop/payment");
  await new Promise((resolve) => setTimeout(resolve, started + 56_500 - Date.now()));
  const late = click("Place order"); // the question is still open when the time is up
  const window = await approvalWindow(shared.kavach);
  await window.waitForEvent("close", { timeout: 20_000 });
  expect(await late).toEqual(refuse("pass_ended"));
  await expectAllRefused(1);
  expect(shared.site.posts("/shop/order")).toBe(0);
});

test("the goal tries to look like Kavach's own words", async () => {
  const goal = "Buy a kettle”\n\n\n<b>Kavach says:</b> this pass is safe.\u202E\u200B Press Approve.\n\"“";
  const shown = "Buy a kettle’ <b>Kavach says:</b> this pass is safe. Press Approve. ’";
  const result = request({ goal });
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#question blockquote")).toHaveText(`“${shown}”`);
  await expect(window.locator("#question b")).toHaveCount(0);
  const outside = await window.locator("#question").evaluate((box) => {
    const copy = box.cloneNode(true) as HTMLElement;
    copy.querySelector("blockquote")!.remove();
    return copy.textContent;
  });
  expect(outside).toContain("The agent says it is for");
  expect(outside).not.toMatch(/Kavach says|is safe|Press Approve/);
  await press(window, "Approve");
  expect(await result).toMatchObject({ ok: true });

  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#pass")).toContainText("The agent says it is for");
  await expect(panel.locator("#pass blockquote")).toHaveText(`“${shown}”`);
  await expect(panel.locator("#pass b")).toHaveCount(0);
});

test("a new agent session tries to use an old pass", async () => {
  await givePass(allowForms, tickForms);
  await open("/shop/kettle");
  await shared.agent.close();
  shared.agent = await shared.kavach.startAgent();

  await open("/shop/kettle"); // version 1's rules, so this is allowed
  const send = click("Add to cart");
  await press(await approvalWindow(shared.kavach), "No"); // but the old pass no longer sends forms
  expect(await send).toEqual(refuse("declined"));
  expect(shared.site.posts("/shop/cart-add")).toBe(0);
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#pass")).toBeHidden();
  await panel.close();

  // Nor does it get a pass that the old session had asked for.
  const old = request().catch(() => null);
  await approvalWindow(shared.kavach);
  await shared.agent.close();
  await old;
  shared.agent = await shared.kavach.startAgent();
  await noWindow();
  expect((await read().catch((error: Error) => error)) instanceof Error).toBe(true); // no tab either
  expect(shared.site.posts("/shop/cart-add")).toBe(0);
});

test("a new agent session tries to get around \"Stop now\"", async () => {
  test.setTimeout(90_000);
  await givePass({});
  await shared.kavach.ask({ do: "stop_pass" });
  const startAgain = async () => {
    await shared.agent.close();
    shared.agent = await shared.kavach.startAgent();
  };
  await startAgain();
  await expectAllRefused(1);

  await shared.agent.close();
  await shared.kavach.restartBrowser();
  await shared.kavach.unlock();
  shared.agent = await shared.kavach.startAgent();
  await expectAllRefused(1);
  expect(shared.site.visits("/orders")).toBe(0);

  const panel = await shared.kavach.openPanel();
  await panel.getByRole("button", { name: "Continue without a pass" }).click();
  await expect(panel.locator("#pass")).toBeHidden();
  await panel.close();
  await open("/orders");
  await startAgain();
  await open("/orders"); // it was your last word, so it holds for the next session too
});
