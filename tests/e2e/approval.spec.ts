import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, openTab, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click } = shared;
const clicked = (changed: boolean) => ({ ok: true, tool: "click", changed });
const approved = { ...clicked(true), approved: true }; // the agent is told that you said yes
const sitePage = (path: string) => shared.kavach.context.pages().find((page) => page.url() === shared.site.home + path)!;

test("approve in the panel", async () => {
  await open("/click");
  const panel = await shared.kavach.openPanel();
  const result = click("Delete account");
  const question = panel.locator("#question");
  await expect(question).toContainText(shared.site.home);
  await expect(question).toContainText("“Delete account”");
  expect(shared.site.posts("/delete")).toBe(0);
  expect(approvalPages(shared.kavach)).toEqual([]);

  await question.getByRole("button", { name: "Yes" }).click();
  expect(await result).toEqual(approved);
  expect(shared.site.posts("/delete")).toBe(1);
  await expect(question).toBeHidden();
  await expect(panel.locator("#record > li").first()).toContainText("you said yes");
});

test("a new question comes into view and to the keyboard, whichever tab you are in", async () => {
  await open("/click");
  const panel = await shared.kavach.openPanel();
  await panel.setViewportSize({ width: 360, height: 420 });
  const now = panel.locator("#view-now");
  const heading = panel.locator("#question h2").first();

  await openTab(panel, "Vault");
  await panel.getByRole("button", { name: "Add a login" }).click();
  await panel.getByRole("form", { name: "Login", exact: true }).getByLabel("Name, which the agent sees").fill("half");
  const result = click("Delete account");
  await expect(heading).toHaveText("Let the agent press “Delete account”?");
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(heading).toBeFocused(); // so what you were typing goes nowhere, and not to a button
  await expect(panel.locator("#announce")).toHaveText("Kavach needs your answer to a question.");
  await now.evaluate((main) => main.scrollTo(0, main.scrollHeight)); // the panel refreshes every second, and must not undo this
  const where = await now.evaluate((main) => main.scrollTop);
  await panel.waitForTimeout(2500);
  expect(await now.evaluate((main) => main.scrollTop)).toBe(where);
  await panel.locator("#question").getByRole("button", { name: "No" }).click();
  expect(await result).toEqual(refuse("declined"));

  await openTab(panel, "Vault");
  await expect(panel.getByRole("form", { name: "Login", exact: true }).getByLabel("Name, which the agent sees")).toHaveValue("half"); // still there
  await openTab(panel, "Record");
  const pass = shared.agent.call("request_pass", { goal: "Buy the blue kettle", sites: [shared.site.home] });
  await expect(heading).toHaveText("Allow this task?");
  await expect(heading).toBeInViewport({ ratio: 1 });
  await panel.getByRole("button", { name: "Refuse" }).click();
  expect(await pass).toEqual(refuse("declined"));
});

test("approve in a window when the panel is closed", async () => {
  await open("/click");
  const result = click("Continue");
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#question")).toContainText(shared.site.home);
  await expect(window.locator("#question")).toContainText("“Continue”");
  await press(window, "Yes");
  expect(await result).toEqual(approved);
  expect(shared.site.posts("/continue")).toBe(1);
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
});

test("no, a closed window, and no answer", async () => {
  await open("/click");
  const no = click("Delete account");
  await press(await approvalWindow(shared.kavach), "No");
  expect(await no).toEqual(refuse("declined"));
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);

  const closed = click("Delete account");
  await (await approvalWindow(shared.kavach)).close();
  expect(await closed).toEqual(refuse("declined"));

  expect(await click("Delete account")).toEqual(refuse("no_answer"));
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  expect(shared.site.posts("/delete")).toBe(0);
});

test("a cancelled request removes the approval", async () => {
  await open("/click");
  const cancel = new AbortController();
  const result = click("Delete account", cancel.signal).catch(() => "cancelled");
  await approvalWindow(shared.kavach);
  cancel.abort();
  expect(await result).toBe("cancelled");
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  expect(shared.site.posts("/delete")).toBe(0);
});

test("locking while Kavach asks removes the question", async () => {
  await open("/click");
  const panel = await shared.kavach.openPanel();
  const result = click("Delete account");
  await expect(panel.locator("#question")).toBeVisible();
  await panel.getByRole("button", { name: "Lock now" }).click();
  expect(await result).toEqual(refuse("locked"));
  await expect(panel.locator("#question")).toBeHidden();
  expect(shared.site.posts("/delete")).toBe(0);
});

test("a button that changed while waiting isn't clicked", async () => {
  for (const change of ["button.textContent = 'Delete everything'", "button.form.action = '/continue'", "button.remove()"]) {
    await open("/click");
    const result = click("Delete account");
    const window = await approvalWindow(shared.kavach);
    await sitePage("/click").evaluate(`{ const button = document.querySelector("button"); ${change} }`);
    await press(window, "Yes");
    expect(await result, change).toEqual(refuse("stale_id"));
    await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  }
  expect(shared.site.posts("/delete") + shared.site.posts("/continue")).toBe(0);
});

test("a worker that stops while waiting never clicks", async () => {
  await open("/click");
  const result = click("Delete account");
  await approvalWindow(shared.kavach);
  await shared.kavach.stopWorker();
  expect(await result).toEqual(refuse("interrupted"));
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0); // it closes itself, because nobody is asking now
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#status")).toHaveText("Connected");
  await read();
  expect(shared.site.posts("/delete")).toBe(0);
});

test("pages can't approve", async () => {
  await open("/click");
  const panel = await shared.kavach.openPanel();
  const result = click("Delete account");
  await expect(panel.locator("#question")).toBeVisible();

  const address = `chrome-extension://${shared.kavach.extensionId}/approval/approval.html`;
  const page = sitePage("/click");
  await page.evaluate((address) => {
    const frame = document.createElement("iframe");
    frame.src = address;
    document.body.append(frame);
  }, address);
  await page.waitForTimeout(500);
  expect(await page.frames().at(-1)!.locator("#question").count()).toBe(0);

  // Runs in the page as Kavach's own content script would. It even knows which question is open.
  const answer = await panel.evaluate(async () => {
    const { question } = await chrome.runtime.sendMessage({ do: "status" });
    const [tab] = await chrome.tabs.query({ url: "http://localhost/*" });
    const [run] = await chrome.scripting.executeScript({
      target: { tabId: tab!.id! },
      args: [question.id],
      func: (id) => chrome.runtime.sendMessage({ do: "answer", id, yes: true }).catch(() => null),
    });
    return run!.result ?? null;
  });
  expect(answer).toBe(null);
  await panel.locator("#question").getByRole("button", { name: "No" }).click();
  expect(await result).toEqual(refuse("declined"));
  expect(shared.site.posts("/delete")).toBe(0);
});

test("the question names the site of the frame a button is in", async () => {
  const page = await open("/frames");
  const pay = page.items.find((item) => item.type === "button" && item.frame === shared.site.otherSite)!;
  const result = shared.agent.call("click", { id: (pay as { id: number }).id });
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#question")).toContainText(shared.site.otherSite);
  await press(window, "No");
  expect(await result).toEqual(refuse("declined"));
});

test("the question says when a form goes to another site, or a button has no site of its own", async () => {
  await open("/sends-elsewhere");
  for (const [label, words] of [["Go on", `sends it to ${shared.site.otherSite}`], ["Buy", "a frame without a site of its own"]] as const) {
    const result = click(label);
    const window = await approvalWindow(shared.kavach);
    await expect(window.locator("#question")).toContainText(words);
    await press(window, "No");
    expect(await result).toEqual(refuse("declined"));
    await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  }
});
