// The page that opens when Kavach is new in a browser, and its one button.
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { startKavach } from "./harness.ts";

type Kavach = Awaited<ReturnType<typeof startKavach>>;
let kavach: Kavach;
test.beforeEach(async () => {
  kavach = await startKavach();
});
test.afterEach(async () => kavach.close());

const welcomes = () => kavach.context.pages().filter((page) => page.url().endsWith("/welcome/welcome.html"));

test("a new Kavach shows one page, whose button opens the side panel", async () => {
  await expect.poll(() => welcomes().length).toBe(1);
  const page = welcomes()[0]!;
  await expect(page.getByText("Step 2 of 4")).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(1);
  const panels = () => page.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ["SIDE_PANEL" as chrome.runtime.ContextType] })).length);
  expect(await panels()).toBe(0);
  await page.getByRole("button", { name: "Open Kavach" }).click();
  await expect.poll(panels).toBe(1);
  await expect(page.getByRole("status")).toContainText("at the side");
});

test("it doesn't come after an update", async () => {
  await expect.poll(() => welcomes().length).toBe(1);
  const panel = await kavach.openPanel();
  await welcomes()[0]!.close();
  await panel.evaluate(() => chrome.runtime.reload()).catch(() => {}); // Chrome counts this as an update, and closes the panel
  await kavach.context.newPage().then((page) => page.waitForTimeout(1500));
  expect(welcomes()).toEqual([]);
});

// The test browser says "install" at each start, because of the way it gets the extension. An ordinary Chrome doesn't.
test("it doesn't come to somebody who has a pairing already", async () => {
  await kavach.pair();
  await kavach.restartBrowser();
  await kavach.openPanel().then((page) => page.waitForTimeout(1500));
  expect(welcomes()).toEqual([]);
});

test("Kavach asks for no more permissions than before", async () => {
  const { permissions, host_permissions } = JSON.parse(await readFile("extension/manifest.json", "utf8"));
  expect(permissions).toEqual(["storage", "scripting", "sidePanel", "alarms", "webNavigation"]);
  expect(host_permissions).toEqual(["http://*/*", "https://*/*"]);
});
