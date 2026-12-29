import { test, expect, type Page } from "@playwright/test";
import { expectedTexts, refuse } from "../../shared/refusals.ts";
import { MAX_ENTRIES, type LogEntry } from "../../extension/worker/pass-log.ts";
import { approvalPages, approvalWindow, NO_MORE_FORMS, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill, givePass, valueOf } = shared;
const openPage = (address: string) => shared.agent.call("open_page", { address });
const question = (window: Awaited<ReturnType<typeof approvalWindow>>) => window.locator("#question");
const noWindow = () => expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
const tickForms = (window: Awaited<ReturnType<typeof approvalWindow>>) => window.getByLabel("Send forms").check();
const stop = () => shared.kavach.ask({ do: "stop_pass" });

const login = { Email: "{{vault:shop.username}}", Password: "{{vault:shop.password}}" };
const clicked = { ok: true, tool: "click", changed: true };
const filled = (count: number) => ({ ok: true, tool: "fill", filled: count });

test.beforeEach(async () => {
  const { home, otherSite } = shared.site;
  const { ask } = shared.kavach;
  await ask({ do: "save_login", login: { name: "shop", sites: [home], username: "priya@example.com", password: "S3cret!pass" } });
  await ask({ do: "save_login", login: { name: "other", sites: [otherSite], username: "priya", password: "0ther!pass" } });
  await ask({ do: "save_detail", detail: { kind: "NAME", values: ["Priya Sharma"] } });
  await ask({ do: "save_detail", detail: { kind: "EMAIL", values: ["priya@example.com"] } });
});

/** Answers the question that must come, after checking what it says. */
async function answer(name: "Yes" | "No", ...words: string[]) {
  const window = await approvalWindow(shared.kavach);
  for (const word of words) await expect(question(window)).toContainText(word);
  await press(window, name);
  await noWindow();
}

async function log(): Promise<LogEntry[]> {
  const panel = await shared.kavach.openPanel();
  const { passLog } = (await panel.evaluate(() => chrome.storage.session.get("passLog"))) as { passLog: LogEntry[] };
  await panel.close();
  return passLog;
}

test("shopping with one approval", async () => {
  await givePass({ logins: ["shop"], details: ["MY_NAME"], forms: true }, null, "without asking");
  await noWindow();
  const opened: Page[] = []; // a closed window still knows its address
  shared.kavach.context.on("page", (page) => opened.push(page));
  const questions = () => opened.filter((page) => page.url().includes("approval")).length;

  await open("/shop/login");
  expect(await fill(login)).toEqual(filled(2));
  expect(await click("Sign in")).toEqual(clicked);
  await read();
  expect(await click("Add to cart")).toEqual(clicked);
  await read();
  expect(await click("Checkout")).toEqual(clicked);
  await read();
  expect(await fill({ "Full name": "[MY_NAME]" })).toEqual(filled(1));
  expect(await valueOf("#name")).toBe("Priya Sharma");
  expect(await click("Continue")).toEqual(clicked);
  expect((await read()).title).toBe("Payment");
  expect(questions()).toBe(0);

  const pay = click("Place order");
  await answer("Yes", "“Place order”", "This looks like paying.");
  expect(await pay).toEqual({ ...clicked, approved: true });
  expect(questions()).toBe(1);
  expect((await read()).title).toBe("Thank you");

  const entries = await log();
  expect(entries.filter(({ unasked }) => unasked).map(({ unasked, button, site }) => [unasked, button, site])).toEqual(
    ["Add to cart", "Checkout", "Continue"].map((button) => ["form", button, shared.site.home]),
  );
  expect(entries.find(({ login }) => login)).toMatchObject({ login: "shop", tool: "fill" });
  expect(entries.find(({ details }) => details)).toMatchObject({ details: ["MY_NAME"] });
  expect(entries.filter(({ asked }) => asked).map(({ asked }) => asked)).toEqual([
    [{ kind: "pass", answer: "yes" }], [{ kind: "click", answer: "yes" }],
  ]);
  expect(JSON.stringify(entries)).not.toMatch(/Priya|S3cret/);

  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#record > li", { hasText: "sent a form without asking: “Add to cart”" })).toHaveCount(1);
});

test("with forms off, a form asks", async () => {
  await givePass({ forms: true });
  await open("/shop/kettle");
  const result = click("Add to cart");
  await answer("No", "This sends a form.");
  expect(await result).toEqual(refuse("declined"));
  expect(shared.site.posts("/shop/cart-add")).toBe(0);
});

test("at a question about an ordinary form, you can allow the others in this pass", async () => {
  await givePass({ forms: true });
  await open("/shop/kettle");
  const first = click("Add to cart");
  const window = await approvalWindow(shared.kavach);
  await expect(question(window).getByRole("button")).toHaveText(["Yes, this once", "No", NO_MORE_FORMS, "Stop now"]);
  await expect(question(window)).toContainText("It also sends this one.");
  await press(window, NO_MORE_FORMS);
  expect(await first).toEqual({ ...clicked, approved: true });
  await noWindow();
  await read();
  expect(await click("Checkout")).toEqual(clicked); // not asked
  expect((await shared.kavach.ask({ do: "status" })).pass).toMatchObject({ forms: true, messages: false });
  expect((await log()).at(-1)).toMatchObject({ unasked: "form", button: "Checkout" });
  await open("/shop/payment");
  const pay = click("Place order");
  await answer("No", "paying");
  expect(await pay).toEqual(refuse("declined"));

  const panel = await shared.kavach.openPanel();
  await panel.getByRole("button", { name: "Stop now" }).click();
  await expect(panel.locator("#receipt")).toContainText("“Add to cart” on " + shared.site.home + ": you said yes, and not to ask again about ordinary forms");
  await panel.close();
  await givePass({}); // it was only for that pass
  await open("/shop/kettle");
  const again = click("Add to cart");
  await answer("No", "This sends a form.");
  expect(await again).toEqual(refuse("declined"));
});

/** The question must come without the button that allows the other forms too. */
async function expectNoOffer(what: string, send: () => ReturnType<typeof click>, hasPass = true) {
  const result = send();
  const window = await approvalWindow(shared.kavach);
  await expect(question(window).getByRole("button"), what).toHaveText(["Yes, this once", "No", ...(hasPass ? ["Stop now"] : [])]);
  await press(window, "No");
  expect(await result, what).toEqual(refuse("declined"));
  await noWindow();
}

test("that button is only there for an ordinary form, and a yes doesn't count as pressing it", async () => {
  await open("/shop/kettle");
  await expectNoOffer("without a pass", () => click("Add to cart"), false);
  await givePass({});
  await open("/shop/payment");
  await expectNoOffer("paying", () => click("Place order"));
  for (const path of ["/signs-heading", "/signs-password", "/signs-text-box"]) {
    await open(path);
    await expectNoOffer(path, () => click("Continue"));
  }
  await open("/enter");
  await expectNoOffer("Enter that deletes", () => shared.enter("Reason"));

  await open("/shop/kettle");
  const once = click("Add to cart");
  await answer("Yes");
  expect(await once).toEqual({ ...clicked, approved: true });
  await read();
  const next = click("Checkout");
  await answer("No", "send"); // asked again
  expect(await next).toEqual(refuse("declined"));
});

test("nor is it there for a form in a frame, or on a site you added later", async () => {
  const { home, otherSite } = shared.site;
  await givePass({});
  await open("/frames-a-form");
  await expectNoOffer("a frame", () => click("Continue"));
  const visit = openPage(`${otherSite}/signs-far-before`);
  await answer("Yes", otherSite);
  expect(await visit).toMatchObject({ ok: true });
  await read();
  await expectNoOffer("a site added later", () => click("Continue"));
  expect(shared.site.posts("/continue"), home).toBe(0);
});

test("an answer for the whole pass counts as one yes where Kavach didn't offer it", async () => {
  await givePass({});
  await open("/shop/payment");
  const panel = await shared.kavach.openPanel();
  const pay = click("Place order");
  await expect(question(panel)).toBeVisible();
  const { question: open_ } = await shared.kavach.ask({ do: "status" });
  await shared.kavach.ask({ do: "answer", id: open_!.id, yes: true, forPass: true });
  expect(await pay).toMatchObject({ ok: true });
  expect((await shared.kavach.ask({ do: "status" })).pass).toMatchObject({ forms: false });
});

test("messages have their own choice, and danger signs always ask", async () => {
  await givePass({}, tickForms);
  for (const [path, words] of [["/signs-text-box", "a message"], ["/signs-heading", "deleting"], ["/signs-card", "paying"], ["/signs-password", "security"]] as const) {
    await open(path);
    const result = click("Continue");
    await answer("No", words);
    expect(await result).toEqual(refuse("declined"));
  }
  await stop();
  await givePass({}, (window) => window.getByLabel("Send messages").check());
  await open("/signs-text-box");
  expect(await click("Continue")).toMatchObject({ ok: true });
  expect((await log()).at(-1)).toMatchObject({ unasked: "message", button: "Continue" });
  expect(shared.site.posts("/continue")).toBe(1);
});

test("Enter follows the same rules", async () => {
  await givePass({}, tickForms);
  await open("/shop/kettle");
  expect(await shared.enter("Quantity")).toMatchObject({ ok: true, changed: true });
  expect((await read()).title).toBe("Your cart");
  await open("/enter");
  const result = shared.enter("Reason"); // its button says "Delete account"
  await answer("No", "deleting");
  expect(await result).toEqual(refuse("declined"));
  expect((await log()).filter(({ unasked }) => unasked)).toMatchObject([{ tool: "press_enter", unasked: "form", button: "Add to cart" }]);
});

test("a site outside the pass", async () => {
  const { home, otherSite } = shared.site;
  await givePass({}, tickForms);
  const no = openPage(`${otherSite}/shop/kettle`);
  const window = await approvalWindow(shared.kavach);
  await expect(question(window)).toContainText(`Site: ${otherSite}`);
  await expect(question(window)).not.toContainText(home);
  await press(window, "No");
  expect(await no).toEqual(refuse("declined"));
  expect(shared.site.visits("/shop/kettle")).toBe(0);
  await noWindow();

  const yes = openPage(`${otherSite}/shop/kettle`);
  await answer("Yes", "Sending forms and messages there still asks you");
  expect(await yes).toMatchObject({ ok: true });
  await read();
  const form = click("Add to cart"); // "Send forms" was for the first sites
  await answer("No", otherSite);
  expect(await form).toEqual(refuse("declined"));
  expect(await openPage(`${otherSite}/orders`)).toMatchObject({ ok: true }); // not asked twice
});

test("a page that sends the agent on to another site", async () => {
  const { otherSite } = shared.site;
  await givePass({});
  const moved = openPage(`${shared.site.home}/sent-on`);
  await answer("No", otherSite);
  expect(await moved).toEqual(refuse("declined"));

  // The tab shows that site now. Nothing about it reaches the agent, with any tool.
  for (const [tool, args] of [["read_page", {}], ["switch_tab", { id: 1 }]] as const) {
    const result = shared.agent.call(tool, args);
    await answer("No", otherSite);
    expect(await result, tool).toEqual(refuse("declined"));
  }
  expect(shared.agent.rawOutput()).not.toContain(otherSite);
  expect(shared.agent.rawOutput()).not.toContain("Your orders");

  const allowed = shared.agent.call("read_page");
  await answer("Yes", otherSite);
  expect(await allowed).toMatchObject({ ok: true, page: { title: "Orders" } });
});

test("a tab on a site outside the pass is listed without its address", async () => {
  const { otherSite } = shared.site;
  await givePass({});
  await open("/leaves");
  expect(await click("Other site")).toMatchObject({ newTab: { id: 2, from: 1 } });
  expect(await shared.agent.call("switch_tab", { id: 1 })).toMatchObject({ ok: true });
  expect((await read()).tabs).toEqual([
    { id: 1, address: `${shared.site.home}/leaves`, current: true }, { id: 2, address: "", outsidePass: true, current: false },
  ]);
  expect(shared.agent.rawOutput()).not.toContain(otherSite);
});

test("a frame from a site outside the pass can't be used without asking", async () => {
  await givePass({}, tickForms);
  const page = await open("/frames");
  const pay = page.items.find((item) => item.type === "button" && item.frame === shared.site.otherSite) as { id: number };
  const result = shared.agent.call("click", { id: pay.id });
  await answer("No", `Site: ${shared.site.otherSite}`);
  expect(await result).toEqual(refuse("declined"));
});

test("a login or detail outside the pass", async () => {
  await givePass({});
  await open("/shop/login");
  // Version 1's checks come first, and are never turned into a question.
  expect(await fill({ Email: "{{vault:other.username}}", Password: "{{vault:other.password}}" })).toEqual(refuse("wrong_site"));
  expect(await fill({ Email: login.Password })).toEqual(refuse("wrong_field"));
  expect(await fill({ Email: "{{vault:bank.username}}" })).toEqual(refuse("unknown_secret"));
  expect(approvalPages(shared.kavach)).toEqual([]);

  const no = fill(login);
  await answer("No", "Login: shop");
  expect(await no).toEqual(refuse("declined"));
  expect([await valueOf("#email"), await valueOf("#pw")]).toEqual(["", ""]);
  const yes = fill(login);
  await answer("Yes", "Login: shop");
  expect(await yes).toEqual({ ...filled(2), approved: true });
  expect(await fill(login)).toEqual(filled(2));

  await open("/shop/address");
  const detail = fill({ "Full name": "[MY_NAME]" });
  await answer("Yes", "Detail: [MY_NAME], which is Priya Sharma");
  expect(await detail).toEqual({ ...filled(1), approved: true });
  expect(await valueOf("#name")).toBe("Priya Sharma");
  expect(shared.agent.rawOutput()).not.toContain("Priya");
});

test("a field that changes while you are asked gets nothing", async () => {
  await givePass({});
  await open("/shop/address");
  const result = fill({ "Full name": "[MY_NAME]" });
  await approvalWindow(shared.kavach);
  const page = shared.kavach.context.pages().find((page) => page.url().endsWith("/shop/address"))!;
  await page.evaluate(() => (document.querySelector("input")!.type = "url"));
  await answer("Yes");
  expect(await result).toEqual(refuse("stale_id"));
  expect(await valueOf("#name")).toBe("");
});

test("a lock and a browser restart end the pass, and the agent stays stopped", async () => {
  test.setTimeout(90_000);
  await givePass({});
  await open("/orders");
  await shared.kavach.ask({ do: "lock" });
  expect(await openPage(shared.site.home)).toEqual(refuse("locked"));
  await shared.kavach.unlock();
  expect(await openPage(shared.site.home)).toEqual(refuse("pass_ended"));

  await givePass({});
  expect(await openPage(shared.site.home)).toMatchObject({ ok: true });
  await noWindow();
  await shared.kavach.restartBrowser();
  await shared.kavach.unlock();
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#status")).toHaveText("Connected");
  await expect(panel.locator("#pass")).toContainText("The pass has ended");
  await panel.close();
  expect(await openPage(shared.site.home)).toEqual(refuse("pass_ended"));
});

test("\"Stop now\" while a question is open, or while a page is loading", async () => {
  await givePass({});
  await open("/shop/payment");
  const panel = await shared.kavach.openPanel();
  const pay = click("Place order");
  await expect(panel.locator("#question")).toBeVisible();
  await panel.getByRole("button", { name: "Stop now" }).click();
  expect(await pay).toEqual(refuse("pass_ended"));
  await expect(panel.locator("#question")).toBeHidden();
  await panel.close();
  expect(shared.site.posts("/shop/order")).toBe(0);
  expect((await log()).at(-1)).toMatchObject({ tool: "click", outcome: "pass_ended" });

  await givePass({}, tickForms);
  const slow = openPage(`${shared.site.home}/slow`);
  const next = shared.agent.call("read_page"); // waits for its turn
  await expect.poll(() => shared.site.visits("/slow")).toBe(1);
  await stop();
  expect([await slow, await next]).toEqual([refuse("pass_ended"), refuse("pass_ended")]);
});

test("a form that was already sent when you stopped is still in the log", async () => {
  await givePass({}, tickForms);
  await open("/slow-form");
  const result = click("Go on"); // the next page takes a while
  await expect.poll(() => shared.site.posts("/slow")).toBe(1);
  await stop();
  expect(await result).toEqual(refuse("stopped_midway")); // so that the agent doesn't send it again
  expect((await log()).at(-1)).toMatchObject({ unasked: "form", button: "Go on", outcome: "stopped_midway" });
});

test("the same if a lock cuts it short", async () => {
  await givePass({}, tickForms);
  await open("/slow-form");
  const result = click("Go on");
  await expect.poll(() => shared.site.posts("/slow")).toBe(1);
  await shared.kavach.ask({ do: "lock" });
  expect(await result).toEqual(refuse("stopped_midway"));
  expect(await shared.agent.call("read_page")).toEqual(refuse("locked"));
});

test("you let the agent go on without a pass, or with a new one", async () => {
  await givePass({}, tickForms);
  await stop();
  const panel = await shared.kavach.openPanel();
  await panel.getByRole("button", { name: "Continue without a pass" }).click();
  await expect(panel.locator("#pass")).toBeHidden();
  await panel.close();
  await open("/shop/kettle");
  const result = click("Add to cart"); // version 1's rules
  await answer("No", "This sends a form.");
  expect(await result).toEqual(refuse("declined"));
  const visit = openPage(shared.site.otherSite);
  await answer("Yes", "Let this text go to another site?"); // the border doesn't end with the pass
  expect(await visit).toMatchObject({ ok: true });

  await givePass({}, tickForms);
  await open("/shop/kettle");
  expect(await click("Add to cart")).toEqual(clicked);
});

test("without a pass nothing changes", async () => {
  await open("/shop/kettle");
  const result = click("Add to cart");
  await answer("Yes", "This sends a form.");
  expect(await result).toEqual({ ...clicked, approved: true });
  expect(await openPage(`${shared.site.home}/sent-on`)).toEqual({ ok: true, tool: "open_page", address: `${shared.site.otherSite}/orders?token=[HIDDEN]` });
  await expect((await shared.kavach.openPanel()).locator("#pass")).toBeHidden();
  expect(await log()).toBe(undefined);
});

test("the panel shows the pass and the time left", async () => {
  const { home } = shared.site;
  await givePass({ logins: ["shop"], details: ["MY_NAME"], minutes: 5 }, tickForms);
  const pass = (await shared.kavach.openPanel()).locator("#pass");
  for (const words of ["The agent wrote that it is for this. Kavach can't check it", "“Buy the blue kettle”", home, "shop", "[MY_NAME]", "Sends forms without asking"]) {
    await expect(pass).toContainText(words);
  }
  await expect(pass).toContainText(/[45] min/);
  await expect(pass).not.toContainText("messages without asking");
});

// ---- Found by the review of Stage 3 ----

for (const [how, send] of [["a click", () => click("Confirm")], ["Enter", () => shared.enter("City")]] as const) {
  test(`a form that only a script sends gets the same checks, with ${how}`, async () => {
    test.setTimeout(60_000);
    const { home, otherSite } = shared.site;
    await givePass({}, tickForms);
    for (const [path, words] of [
      ["/script-delete", "deleting"], ["/script-password", "security"], ["/script-card", "paying"], ["/script-text-box", "a message"],
      ["/script-elsewhere", otherSite],
    ] as const) {
      await open(path);
      const result = send();
      await answer("No", words);
      expect(await result, path).toEqual(refuse("declined"));
    }
    expect(shared.site.posts("/account/delete") + shared.site.posts("/continue")).toBe(0);

    await open("/script-ordinary");
    expect(await send()).toMatchObject({ ok: true, changed: true });
    expect((await log()).at(-1)).toMatchObject({ unasked: "form", site: home });
  });
}

test("a form in a frame always asks", async () => {
  const { home, otherSite } = shared.site;
  await givePass({}, tickForms);
  for (const site of [otherSite, home]) {
    const visit = openPage(`${site}/frames-a-form`);
    // The first page is on a site added later, and its form on the first one. The second address looks like a copy of the first.
    await answer("Yes", otherSite);
    expect(await visit).toMatchObject({ ok: true });
    await read();
    const result = click("Continue");
    await answer("No", home);
    expect(await result).toEqual(refuse("declined"));
  }
  expect(shared.site.posts("/continue")).toBe(0);
});

test("a very long button is cut short in the log", async () => {
  await givePass({}, tickForms);
  const page = await open("/long-label");
  const button = page.items.find((item) => item.type === "button") as { id: number };
  expect(await shared.agent.call("click", { id: button.id })).toEqual(clicked);
  const entry = (await log()).at(-1)!;
  expect(entry).toMatchObject({ unasked: "form" });
  expect(entry.button!.length).toBe(200);
});

test("a form that the browser won't send may still be sent by a script, so it is in the log", async () => {
  await givePass({}, tickForms);
  await open("/script-invalid");
  expect(await click("Save")).toEqual({ ...refuse("invalid_form"), fields: [{ id: expect.any(Number), expects: expectedTexts.missing }] });
  expect(shared.site.posts("/continue")).toBe(1);
  expect((await log()).at(-1)).toMatchObject({ unasked: "form", button: "Save", outcome: "invalid_form" });
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#record > li").first()).toContainText("tried to send a form without asking");
});

test("a pass ends when its log is full, so that nothing happens without a log", async () => {
  await givePass({}, tickForms);
  const panel = await shared.kavach.openPanel();
  await panel.evaluate(async (count) => {
    const { pass } = (await chrome.storage.session.get("pass")) as { pass: { id: string } };
    await chrome.storage.session.set({ passLog: Array(count).fill({ passId: pass.id }) });
  }, MAX_ENTRIES - 1);
  expect(await openPage(`${shared.site.home}/shop/kettle`)).toMatchObject({ ok: true }); // the last one that fits
  expect(await shared.agent.call("read_page", {})).toEqual(refuse("pass_ended"));
  await expect(panel.locator("#pass")).toContainText("The pass has ended");
});

test("adding a site lists the details that could be typed there, and you can untick any", async () => {
  const { home, otherSite } = shared.site;
  await givePass({ details: ["MY_NAME", "MY_EMAIL"] });
  const visit = openPage(`${otherSite}/contact`);
  const window = await approvalWindow(shared.kavach);
  const group = window.getByRole("group", { name: "The agent may then type these there" });
  await expect(group.getByLabel("MY_NAME: Priya Sharma")).toBeChecked();
  await expect(group.getByLabel("MY_EMAIL: priya@example.com")).toBeChecked();
  await group.getByLabel("MY_NAME").uncheck();
  await press(window, "Yes");
  expect(await visit).toMatchObject({ ok: true });
  await noWindow();

  await read();
  expect(await fill({ "Your email": "[MY_EMAIL]" })).toEqual(filled(1)); // no question
  const name = fill({ "Your name": "[MY_NAME]" });
  await answer("No", `Detail: [MY_NAME], which is Priya Sharma, on ${otherSite}`);
  expect(await name).toEqual(refuse("declined"));
  expect(await valueOf("#name")).toBe("");
  // Asking for the same details once more doesn't bring it back.
  expect(await shared.agent.call("request_pass", { goal: "x", sites: [home], details: ["MY_NAME"] })).toMatchObject({ status: "approved" });
  const again = fill({ "Your name": "[MY_NAME]" });
  await answer("Yes", otherSite);
  expect(await again).toEqual({ ...filled(1), approved: true });
  expect(await fill({ "Your name": "[MY_NAME]" })).toEqual(filled(1)); // and now it stays allowed

  await open("/contact"); // on the first site nothing was unticked
  expect(await fill({ "Your name": "[MY_NAME]" })).toEqual(filled(1));
  expect(shared.agent.rawOutput()).not.toContain("Priya");
});
