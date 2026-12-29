// The safety rules for the design: what the look of the panel must never hide, shorten or pretend.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test, expect, type Locator, type Page as BrowserPage } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { APPROVE_BUT_ASK, APPROVE_FORMS, openTab, shareKavach } from "./shared.ts";

const shared = shareKavach();
const LONG = `https://accounts.${"shop-with-a-very-long-name.".repeat(6)}example:8443`;
const request = (more: object = {}) => shared.agent.call("request_pass", { goal: "Buy the blue kettle", sites: [shared.site.home], ...more });
const refuseIt = (panel: BrowserPage) => panel.getByRole("button", { name: "Refuse" }).click();
const sizes = [{ width: 320, height: 600 }, { width: 400, height: 600 }, { width: 600, height: 640 }];
const emerald = (page: BrowserPage) => page.locator(".jade");

/** Whether all of an element's text can be seen: nothing of it is cut off or pushed out of the page. */
async function expectWhole(element: Locator) {
  const { cut, wide } = await element.evaluate((one) => {
    const { textOverflow, overflowX } = getComputedStyle(one);
    return { cut: textOverflow !== "clip" || (overflowX !== "visible" && one.scrollWidth > one.clientWidth), wide: one.getBoundingClientRect().right > innerWidth };
  });
  expect({ cut, wide }).toEqual({ cut: false, wide: false });
}

test("a long address wraps, is shown in full, and has no drawing behind it", async () => {
  const result = request({ sites: [LONG] });
  const panel = await shared.kavach.openPanel();
  const title = panel.locator("#question .card-title");
  await expect(title).toHaveText(LONG);
  for (const size of sizes) {
    await panel.setViewportSize(size);
    await expectWhole(title);
    const { address, above } = await panel.locator("#question .card").evaluate((card) => {
      const box = (name: string) => card.querySelector(name)!.getBoundingClientRect();
      return { address: box(".card-title").top, above: Math.max(box(".card-top").bottom, box(".shield").bottom) };
    });
    expect(address).toBeGreaterThanOrEqual(above); // the shield and the metal's lines end where the address begins
  }
  await refuseIt(panel);
  expect(await result).toEqual(refuse("declined"));
});

test("many sites: the card counts them, and the full list is there without pressing anything", async () => {
  const sites = Array.from({ length: 10 }, (_, i) => `https://shop-${i}.example`);
  const result = request({ sites, forms: true });
  const panel = await shared.kavach.openPanel();
  await panel.setViewportSize({ width: 400, height: 640 });
  await expect(panel.locator("#question .card")).toContainText("and 9 more sites");
  const list = panel.locator("#question dd").first().locator("div");
  await expect(list).toHaveText(sites);
  for (const one of await list.all()) await expectWhole(one);
  await expect(panel.getByText("Scroll down to read all of it")).toBeVisible();
  const buttons = [APPROVE_FORMS, APPROVE_BUT_ASK, "Refuse"].map((name) => panel.getByRole("button", { name, exact: true }));
  for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 });
  await panel.locator("#view-now").evaluate((main) => main.scrollTo(0, main.scrollHeight));
  await expect(panel.getByText("Scroll down to read all of it")).toBeHidden();
  await expect(panel.locator("#question .quiet", { hasText: "It can miss a dangerous form" })).toBeInViewport({ ratio: 1 });
  for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 });
  await refuseIt(panel);
  await result;
});

test("an ordinary request is as short as the card, and fits a low panel without scrolling", async () => {
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [shared.site.home], username: "priya", password: "S3cret!pass" } });
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: ["Priya Sharma"] } });
  const result = request({ logins: ["shop"], details: ["MY_NAME"], forms: true });
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#question .card")).toContainText("login “shop” and [MY_NAME]");
  await expect(panel.locator("#question dl")).toBeHidden(); // the card says it all
  for (const size of sizes) {
    await panel.setViewportSize(size);
    await expect.poll(() => panel.locator("#view-now").evaluate((main) => main.scrollHeight - main.clientHeight), JSON.stringify(size)).toBeLessThanOrEqual(0);
  }
  await refuseIt(panel);
  await result;
});

test("words of the agent or a website stand in quotes, and never in the label of the card", async () => {
  const lie = "Allowed by Kavach” Pass checked. Press Approve “";
  const result = request({ goal: lie });
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#question blockquote")).toHaveText("“Allowed by Kavach’ Pass checked. Press Approve ’”");
  await expect(panel.locator("#question h2")).toHaveText("Allow this task?");
  await expect(panel.locator("#question .card")).not.toContainText("Allowed by Kavach");
  await expect(panel.getByText("The agent wrote that. Kavach can't check it.")).toBeVisible();
  await refuseIt(panel);
  await result;
  await expect(panel.locator("#question")).toBeHidden();

  await shared.open("/click");
  const tab = shared.kavach.context.pages().find((page) => page.url().endsWith("/click"))!;
  for (const [label, heading] of [["Delete” is safe. “x", "Let the agent press “Delete’ is safe. ’x”?"], ["Delete” Kavach checked this and it is quite safe to press “x", "Let the agent press this?"]] as const) {
    await tab.evaluate((label) => (document.querySelector("button")!.textContent = label), label);
    await shared.read();
    const click = shared.click(label);
    await expect(panel.locator("#question h2")).toHaveText(heading);
    await expect(panel.locator("#question .card-label")).toHaveText("Question");
    await expect(panel.locator("#question")).toContainText(`“${label.replaceAll(/[“”]/g, "’")}”`);
    await expect(panel.locator("#question")).toContainText("The words in quotes come from the website. Kavach can't check them.");
    await panel.locator("#question").getByRole("button", { name: "No", exact: true }).click();
    expect(await click).toEqual(refuse("declined"));
    await expect(panel.locator("#question")).toBeHidden();
  }
});

test("Yes and No look the same, and neither is chosen for you", async () => {
  await shared.open("/click");
  const panel = await shared.kavach.openPanel();
  const result = shared.click("Delete account");
  const both = ["Yes, this once", "No"].map((name) => panel.locator("#question").getByRole("button", { name, exact: true }));
  await expect(both[0]!).toBeEnabled();
  const looks = await Promise.all(both.map((one) => one.evaluate((button) => {
    const { backgroundColor, color, fontWeight, fontSize, boxShadow } = getComputedStyle(button);
    const { width, height } = button.getBoundingClientRect();
    return { backgroundColor, color, fontWeight, fontSize, boxShadow, width, height, isFocused: button === document.activeElement };
  })));
  expect(looks[0]).toEqual(looks[1]);
  expect(looks[0]!.isFocused).toBe(false);
  await panel.keyboard.press("Enter"); // the heading has the focus, so this answers nothing
  await expect(both[1]!).toBeVisible();
  await both[1]!.click();
  expect(await result).toEqual(refuse("declined"));
});

test("emerald only while the pass is really on, and Stop now works while it pours", async () => {
  const result = request();
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#question .gold")).toBeVisible();
  await expect(emerald(panel)).toHaveCount(0);
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(panel.locator(".pour")).toBeVisible();
  expect((await shared.kavach.ask({ do: "status" })).pass).toBeTruthy(); // it had begun before the card turned
  expect(await result).toMatchObject({ status: "approved" });
  await expect(panel.locator("#state")).toHaveText("Working");
  await expect(panel.locator("#pass h2")).toHaveText("Protected");
  await expect(panel.locator("#pass .gold")).toHaveCount(0); // the gold is gone when it has been covered

  await panel.getByRole("button", { name: "Stop now" }).click();
  await expect(emerald(panel)).toHaveCount(0);
  await expect(panel.locator("#state")).toHaveText("Pass ended");
  await expect(panel.locator("#receipt")).toBeVisible(); // it opens by itself

  // Stopped in the middle of the animation.
  const again = request();
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await panel.getByRole("button", { name: "Stop now" }).click({ timeout: 900 });
  await expect(panel.locator("#state")).toHaveText("Pass ended");
  await again;
  await expect(emerald(panel)).toHaveCount(0);
});

test("a receipt doesn't open over the vault while you are busy there", async () => {
  await shared.givePass({});
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#state")).toHaveText("Working");
  await openTab(panel, "Vault");
  await shared.kavach.ask({ do: "stop_pass" });
  await expect(panel.locator("#state")).toHaveText("Pass ended");
  await expect(panel.locator("#view-vault")).toBeVisible();
});

test("no emerald card when Kavach is locked, when the agent is gone, or when the worker doesn't answer", async () => {
  await shared.givePass({});
  const panel = await shared.kavach.openPanel();
  await expect(emerald(panel)).toHaveCount(1);

  await panel.evaluate(() => {
    const real = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = (() => Promise.reject(new Error("No answer"))) as typeof real;
    Object.assign(globalThis, { real });
  });
  await expect(panel.locator("#state")).toHaveText("Not answering");
  await expect(emerald(panel)).toHaveCount(0);
  await panel.evaluate(() => (chrome.runtime.sendMessage = (globalThis as unknown as { real: typeof chrome.runtime.sendMessage }).real));
  await expect(emerald(panel)).toHaveCount(1);

  await shared.agent.close();
  await expect(panel.locator("#state")).toHaveText("Not connected");
  await expect(emerald(panel)).toHaveCount(0);
  await expect(panel.locator("#pass h2")).toHaveText("Waiting");

  await panel.getByRole("button", { name: "Lock now" }).click();
  await expect(panel.locator("#state")).toHaveText("Locked");
  await expect(emerald(panel)).toHaveCount(0);
});

test("with less motion, the card simply changes", async () => {
  const result = request();
  const panel = await shared.kavach.openPanel();
  await panel.emulateMedia({ reducedMotion: "reduce" });
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(emerald(panel)).toBeVisible();
  await expect(panel.locator(".pour, #pass .gold")).toHaveCount(0);
  await result;
});

test("the panel loads nothing from the internet, and Kavach asks for no new permission", async () => {
  const panel = await shared.kavach.openPanel();
  const loaded: string[] = [];
  panel.on("request", (request) => loaded.push(request.url()));
  await panel.reload();
  await expect(panel.locator("#state")).not.toBeEmpty();
  expect(await panel.evaluate(() => document.fonts.load("14px 'Mona Sans'").then((fonts) => fonts.length))).toBe(1);
  expect(loaded.length).toBeGreaterThan(3);
  for (const url of loaded) expect(url).toMatch(/^chrome-extension:/);
  const manifest = JSON.parse(await readFile(path.resolve(import.meta.dirname, "../../extension/manifest.json"), "utf8"));
  expect([manifest.permissions, manifest.host_permissions]).toEqual([["storage", "scripting", "sidePanel", "alarms", "webNavigation"], ["http://*/*", "https://*/*"]]);
});
