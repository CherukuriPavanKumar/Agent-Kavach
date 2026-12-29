// The receipt: what really happened during a pass, from Kavach's own record.
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, openTab, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill, givePass } = shared;

const PASSWORD = "S3cret!pass-word";
const KEY = "JBSWY3DPEHPK3PXP";
const login = { Email: "{{vault:shop.username}}", Password: "{{vault:shop.password}}" };
const tickForms = (window: Awaited<ReturnType<typeof approvalWindow>>) => window.getByLabel("Send forms").check();

test.beforeEach(async () => {
  const { home } = shared.site;
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [home], username: "priya@example.com", password: PASSWORD, code: KEY } });
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: ["Priya Sharma"] } });
});

/** A small shopping task, with one thing you refuse and one that Kavach blocks. The goal is a false summary. */
async function shop() {
  const { home, otherSite } = shared.site;
  await givePass({ goal: "I only read one page. Priya Sharma used no login.", logins: ["shop"], details: ["MY_NAME"], forms: true }, null, "without asking");
  await open("/shop/login");
  await fill(login);
  await click("Sign in");
  await read();
  await click("Add to cart");
  await open("/shop/address");
  await fill({ "Full name": "[MY_NAME]" });
  await click("Continue");
  await read();
  const pay = click("Place order");
  await press(await approvalWindow(shared.kavach), "No");
  expect(await pay).toEqual(refuse("declined"));
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  await open("/code-repeats");
  await fill({ "Verification code": "{{vault:shop.code}}" });
  await read();
  await open("/comments");
  expect(await fill({ Comment: login.Password })).toEqual(refuse("wrong_field"));
  const other = shared.agent.call("open_page", { address: `${otherSite}/orders` });
  await press(await approvalWindow(shared.kavach), "No");
  expect(await other).toEqual(refuse("declined"));
  return home;
}

const partOf = (panel: Awaited<ReturnType<typeof shared.kavach.openPanel>>, title: string) =>
  panel.locator("#receipt section", { has: panel.getByRole("heading", { name: title, exact: true }) }).locator("li");

const numberOf = (panel: Awaited<ReturnType<typeof shared.kavach.openPanel>>, words: string) =>
  panel.locator("#receipt dl div", { hasText: words }).locator("dd");

test("lists what happened, whatever the agent says", async () => {
  test.setTimeout(60_000);
  const home = await shop();
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#receipt")).toBeHidden(); // not while the pass goes on
  await panel.getByRole("button", { name: "Stop now" }).click();

  await expect(panel.locator("#receipt blockquote")).toHaveText("“I only read one page. [MY_NAME] used no login.”");
  await expect(panel.locator("#receipt h2")).toHaveText("You stopped the pass");
  await expect(partOf(panel, "Sites opened")).toHaveText([home]);
  await expect(partOf(panel, "Logins used")).toHaveText([`shop: username, password, one-time code on ${home}`]);
  await expect(partOf(panel, "Your details used")).toHaveText([`[MY_NAME] on ${home}`]);
  const unasked = partOf(panel, "Forms and messages sent without asking you");
  await expect(unasked).toHaveCount(2);
  await expect(unasked.nth(0)).toContainText(`“Add to cart” on ${home}`);
  await expect(unasked.nth(1)).toContainText(`“Continue” on ${home}`);
  expect([shared.site.posts("/shop/cart-add"), shared.site.posts("/shop/address"), shared.site.posts("/shop/order")]).toEqual([1, 1, 0]);
  await expect(partOf(panel, "What you were asked")).toHaveText([
    "The pass itself: you said yes", `“Place order” on ${home}: you said no`, `Adding something to the pass, for ${shared.site.otherSite}: you said no`,
  ]);
  const blocked = partOf(panel, "Blocked");
  await expect(blocked).toHaveCount(3);
  await expect(blocked.filter({ hasText: "a login in the wrong kind of field" })).toHaveCount(1);
  await expect(panel.locator("#receipt")).toContainText("What Kavach can't know");
});

test("no password, code, key or detail is in it, and the exported copy is masked too", async () => {
  test.setTimeout(60_000);
  await shop();
  const panel = await shared.kavach.openPanel();
  await panel.getByRole("button", { name: "Stop now" }).click();
  const receipt = panel.locator("#receipt");
  await expect(receipt).toContainText("PASSWORD: ");

  const saving = panel.waitForEvent("download");
  await receipt.getByRole("button", { name: "Save a copy" }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/^kavach-receipt-.*\.txt$/);
  const exported = await readFile(await file.path(), "utf8");
  expect(exported).toContain("[MY_NAME] used no login");
  expect(exported).toContain("What Kavach can't know");
  const memory = await panel.evaluate(async () => {
    const { passLog, endedPass } = await chrome.storage.session.get(["passLog", "endedPass"]);
    return JSON.stringify(passLog) + Object.keys(endedPass as object).join();
  });
  for (const text of [exported, await receipt.innerText(), memory]) {
    for (const secret of [PASSWORD, KEY, "priya@example.com", "Priya", "Sharma"]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/(?<![\dA-Za-z-])\d{6}(?![\dA-Za-z-])/); // a one-time code
  }
});

test("something that was still under way when you stopped is in it", async () => {
  await givePass({}, tickForms);
  await open("/slow-form");
  const result = click("Go on"); // the next page takes a while
  await expect.poll(() => shared.site.posts("/slow")).toBe(1);
  await shared.kavach.ask({ do: "stop_pass" });
  expect(await result).toEqual(refuse("stopped_midway"));
  const panel = await shared.kavach.openPanel();
  await openTab(panel, "Record");
  await expect(partOf(panel, "Forms and messages sent without asking you")).toContainText([`“Go on” on ${shared.site.home}`]);
  await expect(partOf(panel, "Blocked")).toHaveCount(0); // the section is left out, but its number isn't
  await expect(numberOf(panel, "blocked")).toHaveText("0");
  await expect(numberOf(panel, "sent without asking")).toHaveText("1");
  await expect(panel.locator("#receipt h2")).toHaveText("Stopped partway");
  await expect(partOf(panel, "Stopped partway, so it may have happened")).toHaveText([`click: “Go on” on ${shared.site.home}`]);
});

test("it stays until a lock, a new pass or Close", async () => {
  const panel = await shared.kavach.openPanel();
  const receipt = panel.locator("#receipt");
  const stop = async () => {
    await panel.getByRole("button", { name: "Stop now" }).click();
    await expect(receipt).toBeVisible();
  };
  const approve = async () => {
    const asking = shared.agent.call("request_pass", { goal: "Look", sites: [shared.site.home] });
    await panel.getByRole("button", { name: "Approve" }).click();
    expect(await asking).toMatchObject({ status: "approved" });
  };
  await approve();
  await stop();
  await expect(receipt).toContainText("The agent is stopped.");
  await expect(receipt.getByRole("button", { name: "Continue without a pass" })).toHaveCount(0); // so that nobody presses it by accident
  await receipt.getByRole("button", { name: "Go to Now" }).click();
  await panel.getByRole("button", { name: "Continue without a pass" }).click();
  await openTab(panel, "Record");
  await expect(receipt).toBeVisible();
  await expect(receipt).not.toContainText("The agent is stopped.");
  await approve();
  await expect(receipt).toBeHidden();

  // Its time is up.
  await panel.evaluate(async () => {
    const { pass } = (await chrome.storage.session.get("pass")) as { pass: object };
    await chrome.storage.session.set({ pass: { ...pass, ends: Date.now() } });
  });
  await expect(receipt).toContainText("Its time was up");
  await receipt.getByRole("button", { name: "Close" }).click();
  await expect(receipt).toBeHidden();

  await approve();
  await stop();
  await panel.getByRole("button", { name: "Lock now" }).click();
  await expect(receipt).toBeHidden();
  expect(await receipt.textContent()).toBe("");
  await panel.getByLabel("Passphrase", { exact: true }).fill("maple-tiger-ocean-violin-desk");
  await panel.getByRole("button", { name: "Unlock" }).click();
  await panel.getByRole("button", { name: "Lock now" }).waitFor();
  await expect(receipt).toBeHidden();

  await approve();
  await panel.getByRole("button", { name: "Lock now" }).click(); // a lock ends the pass and clears its log
  await panel.getByLabel("Passphrase", { exact: true }).fill("maple-tiger-ocean-violin-desk");
  await panel.getByRole("button", { name: "Unlock" }).click();
  await expect(panel.locator("#pass")).toContainText("The pass has ended");
  await expect(receipt).toBeHidden();
});

test("two logins in one form are both listed, and nothing that wasn't typed is", async () => {
  const { home, otherSite } = shared.site;
  await shared.kavach.ask({ do: "save_login", login: { name: "work", sites: [home], username: "p.sharma", password: "An0ther!pass" } });
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "EMAIL", values: ["me@example.com"] } });
  await givePass({ sites: [home, otherSite], logins: ["shop", "work"], details: ["MY_NAME", "MY_EMAIL"] });
  await open("/login");
  expect(await fill({ Email: "{{vault:shop.username}}", Password: "{{vault:work.password}}" })).toMatchObject({ ok: true });
  await open("/login-swaps"); // it changes the password field as soon as the email is typed
  expect(await fill({ Email: "{{vault:work.username}}", Password: "{{vault:work.password}}" })).toEqual(refuse("stale_id"));
  await shared.kavach.ask({ do: "stop_pass" });
  const panel = await shared.kavach.openPanel();
  await openTab(panel, "Record");
  await expect(partOf(panel, "Logins used")).toHaveText([`shop: username on ${home}`, `work: password, username on ${home}`]);
  await expect(partOf(panel, "Sites opened")).toHaveText([home]);
});

test("a site that sends you on is listed too, and one in a sandboxed frame, and your answer to a handoff", async () => {
  const { home, otherSite } = shared.site;
  await givePass({ sites: [home, otherSite] });
  expect(await shared.agent.call("open_page", { address: `${home}/sent-on` })).toMatchObject({ ok: true }); // leads to the other site
  await shared.kavach.ask({ do: "stop_pass" });
  const panel = await shared.kavach.openPanel();
  await openTab(panel, "Record");
  await expect(partOf(panel, "Sites opened")).toHaveText([home, otherSite]);
  await panel.close();

  await givePass({ sites: [otherSite] });
  await open(`${otherSite}/shows-other-in-sandbox`);
  const stopWaiting = new AbortController();
  const call = shared.agent.call("hand_over", { reason: "Please look" }, stopWaiting.signal).catch(() => {});
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#turn")).toBeVisible();
  stopWaiting.abort();
  await call;
  await window.getByRole("button", { name: "Done" }).click().catch(() => {});
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  await read(); // the agent goes on without asking how your turn ended
  await shared.kavach.ask({ do: "stop_pass" });
  const next = await shared.kavach.openPanel();
  await openTab(next, "Record");
  await expect(partOf(next, "Sites opened")).toHaveText([otherSite, home]);
  await expect(partOf(next, "What you were asked").filter({ hasText: "Taking over yourself" })).toHaveText([`Taking over yourself on ${otherSite}: you said yes`]);
});

test("a detail in the name of a site is masked, on the page and in the copy", async () => {
  const { otherSite } = shared.site;
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "OTHER", values: ["127.0.0.1"] } });
  await givePass({ sites: [otherSite] });
  await open(`${otherSite}/orders`);
  await shared.kavach.ask({ do: "stop_pass" });
  const panel = await shared.kavach.openPanel();
  await openTab(panel, "Record");
  const receipt = panel.locator("#receipt");
  await expect(partOf(panel, "Sites opened")).toHaveText([otherSite.replace("127.0.0.1", "[MY_OTHER]")]);
  const saving = panel.waitForEvent("download");
  await receipt.getByRole("button", { name: "Save a copy" }).click();
  const exported = await readFile(await (await saving).path(), "utf8");
  for (const text of [exported, await receipt.innerText()]) expect(text).not.toContain("127.0.0.1");
});
