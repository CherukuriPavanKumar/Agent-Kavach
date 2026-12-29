import { test, expect, type Page as BrowserPage } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { APPROVE_BUT_ASK, APPROVE_FORMS, approvalPages, approvalWindow, openEdit, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const waiting = { ok: true, tool: "request_pass", status: "waiting" };
const approved = (pass: object) => ({ ok: true, tool: "request_pass", status: "approved", pass });
const noWindow = () => expect.poll(() => approvalPages(shared.kavach).length).toBe(0);

const wanted = () => ({
  goal: "Buy the blue kettle", sites: [`${shared.site.home}/shop/login`, shared.site.otherSite], logins: ["shop"], details: ["MY_NAME", "MY_EMAIL"],
});
const terms = () => ({
  sites: [shared.site.home, shared.site.otherSite], logins: ["shop"], details: ["MY_NAME", "MY_EMAIL"], flows: [], forms: false, messages: false, minutes: 30,
});
const request = (more: object = {}) => shared.agent.call("request_pass", { ...wanted(), ...more });
const question = (page: BrowserPage) => page.locator("#question");
/** One line of the summary, such as "Time". */
const line = (page: BrowserPage, name: string) => question(page).locator("dt", { hasText: new RegExp(`^${name}$`) }).locator("+ dd");

test.beforeEach(async () => {
  const { home } = shared.site;
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [home], username: "priya", password: "S3cret!pass" } });
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: ["Priya Sharma"] } });
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "EMAIL", values: ["priya@example.com"] } });
});

test("approve as it is", async () => {
  const result = request();
  const window = await approvalWindow(shared.kavach);
  await expect(question(window).locator("h2").first()).toHaveText("Allow this task?");
  await expect(question(window)).toContainText("The agent wrote that. Kavach can't check it.");
  await expect(question(window).locator("blockquote")).toHaveText("“Buy the blue kettle”");
  await openEdit(window);
  for (const label of [shared.site.home, shared.site.otherSite, "shop", "MY_NAME", "MY_EMAIL"]) {
    await expect(window.getByLabel(label)).toBeChecked();
  }
  await expect(question(window)).toContainText("Priya Sharma"); // so you know which detail it is. The agent only gets the label.
  await expect(window.getByLabel("Minutes")).toHaveValue("30");
  await expect(question(window)).toContainText("Kavach still asks before anything it recognises as paying");
  await press(window, "Approve");
  expect(await result).toEqual(approved(terms()));
  expect(shared.agent.rawOutput()).not.toContain("Priya");
  await noWindow();
});

test("a short summary comes first, and the changes are behind Edit", async () => {
  const { home, otherSite } = shared.site;
  const result = request({ forms: true, flows: [{ from: home, to: otherSite }] });
  const window = await approvalWindow(shared.kavach);
  await expect(line(window, "Sites")).toHaveText(`${home}${otherSite}`);
  await expect(line(window, "Logins")).toHaveText("shop");
  await expect(line(window, "Details")).toHaveText("MY_NAME: Priya SharmaMY_EMAIL: priya@example.com");
  await expect(line(window, "Between sites")).toHaveText(`Text from ${home} may go to ${otherSite}`);
  await expect(line(window, "Time")).toHaveText("30 minutes");
  await expect(line(window, "Forms")).toHaveText("The agent wants to send them without asking you. You choose below.");
  await expect(line(window, "Messages")).toHaveText("Kavach asks you first.");
  await expect(window.getByText("Kavach still asks before anything it recognises as paying")).toBeVisible();
  for (const box of [window.getByLabel("Minutes"), window.getByLabel("Send messages"), window.getByLabel("Add a site")]) await expect(box).toBeHidden();
  await openEdit(window);
  await expect(window.getByLabel("Minutes")).toBeVisible();
  await press(window, "Refuse");
  expect(await result).toEqual(refuse("declined"));
});

test("the summary always says what Approve would allow", async () => {
  const { home, otherSite } = shared.site;
  const result = request();
  const window = await approvalWindow(shared.kavach);
  await openEdit(window);
  await window.getByLabel(otherSite).uncheck();
  await window.getByLabel("Add a site").fill("https://maps.example/route?x=1");
  await window.getByRole("group", { name: "Logins" }).getByLabel("shop").uncheck();
  await window.getByLabel("MY_EMAIL").uncheck();
  await window.getByLabel("Minutes").fill("1");
  await window.getByLabel("Send forms").check();
  await expect(line(window, "Sites")).toHaveText(`${home}https://maps.example`);
  await expect(line(window, "Logins")).toHaveText("none");
  await expect(line(window, "Details")).toHaveText("MY_NAME: Priya Sharma");
  await expect(line(window, "Time")).toHaveText("1 minute");
  await expect(line(window, "Forms")).toHaveText("Sent on these sites without asking you.");
  await expect(line(window, "Messages")).toHaveText("Kavach asks you first.");
  await press(window, "Approve");
  const pass = { sites: [home, "https://maps.example"], logins: [], details: ["MY_NAME"], flows: [], forms: true, messages: false, minutes: 1 };
  expect(await result).toEqual(approved(pass));
});

for (const [names, forms] of [[["Approve", "Refuse", "Edit"], false], [[APPROVE_FORMS, APPROVE_BUT_ASK, "Refuse", "Edit"], true]] as const) test(`${names.length} buttons stay in view, however long the request is`, async () => {
  const sites = Array.from({ length: 10 }, (_, i) => `https://shop-${i}.example`);
  const result = request({ sites, forms });
  const panel = await shared.kavach.openPanel(); // the lower page of the two
  await panel.setViewportSize({ width: 360, height: 420 });
  const buttons = names.map((name) => panel.getByRole("button", { name: name === "Edit" ? /edit/i : name, exact: true }));
  const expectInView = async () => {
    for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 });
  };
  await expect(buttons.at(-1)!).toBeVisible();
  await expectInView();
  await openEdit(panel);
  await panel.locator("#view-now").evaluate((main) => main.scrollTo(0, 0));
  await expectInView();
  await panel.getByLabel("Minutes").scrollIntoViewIfNeeded();
  await expectInView();
  // The bar with the buttons must not cover the field you go to with the keyboard.
  await panel.locator("#view-now").evaluate((main) => main.scrollTo(0, 0));
  await panel.getByLabel("Add a site").focus();
  const covered = await panel.getByLabel("Add a site").evaluate((field) => {
    const { left, bottom } = field.getBoundingClientRect();
    return document.elementFromPoint(left + 5, bottom - 5) !== field;
  });
  expect(covered).toBe(false);
  await panel.getByRole("button", { name: "Refuse" }).click();
  expect(await result).toEqual(refuse("declined"));
});

test("if the agent asks to send forms, you choose with buttons that are in plain sight", async () => {
  const names = [APPROVE_FORMS, APPROVE_BUT_ASK, "Refuse", "Edit"];
  for (const [name, answer] of [
    [APPROVE_FORMS, approved({ ...terms(), forms: true })], [APPROVE_BUT_ASK, approved(terms())], ["Refuse", refuse("declined")],
  ] as const) {
    const result = request({ forms: true, messages: true });
    const window = await approvalWindow(shared.kavach);
    const buttons = question(window).getByRole("button");
    await expect(buttons).toHaveText(names);
    await expect(question(window).getByText("It can miss a dangerous form")).toBeVisible();
    // None is chosen for you: none has the focus, and the two ways to approve look the same.
    await expect(buttons.first()).toBeEnabled();
    const looks = await buttons.evaluateAll((all) => all.map((one) => {
      const { backgroundColor, color, fontWeight, border } = getComputedStyle(one);
      const { width, height } = one.getBoundingClientRect();
      return JSON.stringify({ backgroundColor, color, fontWeight, border, width, height, focused: one === document.activeElement });
    }));
    expect(looks[0]).toBe(looks[1]);
    for (const look of looks) expect(look).toContain('"focused":false');
    await openEdit(window);
    await expect(window.getByLabel("Send forms")).toHaveCount(0); // it would be a second place for the same choice
    await expect(window.getByLabel("Send messages")).not.toBeChecked();
    // Enter in a text box chooses nothing either.
    await window.getByLabel("Minutes").press("Enter");
    await expect(buttons.first()).toBeVisible();
    await press(window, name);
    expect(await result).toEqual(answer);
    await noWindow();
    await shared.kavach.ask({ do: "stop_pass" });
  }
});

test("both ways to approve wait until you can have read them, and need a site", async () => {
  const result = request({ sites: [shared.site.home], forms: true });
  const window = await approvalWindow(shared.kavach);
  const both = [APPROVE_FORMS, APPROVE_BUT_ASK].map((name) => window.getByRole("button", { name }));
  for (const one of both) await expect(one).toBeEnabled();
  await openEdit(window);
  await window.getByLabel(shared.site.home).uncheck();
  for (const one of both) await expect(one).toBeDisabled();
  await window.getByLabel("Add a site").fill("maps.example");
  await both[0]!.click();
  await expect(window.locator(".problem")).toContainText("in full");
  for (const one of both) await expect(one).toBeEnabled(); // so that you can try again
  await press(window, "Refuse");
  expect(await result).toEqual(refuse("declined"));
});

test("you edit it before you approve", async () => {
  const result = request({ forms: true });
  const panel = await shared.kavach.openPanel();
  await openEdit(panel);
  await panel.getByLabel(shared.site.otherSite).uncheck();
  await panel.getByRole("group", { name: "Logins" }).getByLabel("shop").uncheck();
  await panel.getByLabel("MY_EMAIL").uncheck();
  await panel.getByLabel("Add a site").fill("https://maps.example/route?x=1");
  await panel.getByLabel("Minutes").fill("10");
  await panel.getByLabel("Send messages").check();
  await panel.waitForTimeout(2500); // the panel refreshes every second, and must not undo any of it
  await panel.getByRole("button", { name: APPROVE_BUT_ASK }).click();
  const pass = { sites: [shared.site.home, "https://maps.example"], logins: [], details: ["MY_NAME"], flows: [], forms: false, messages: true, minutes: 10 };
  expect(await result).toEqual(approved(pass));
});

test("no site, or a wrong address, starts nothing", async () => {
  const result = request({ sites: [shared.site.home] });
  const window = await approvalWindow(shared.kavach);
  const approve = window.getByRole("button", { name: "Approve" });
  await expect(approve).toBeEnabled();
  await openEdit(window);
  await window.getByLabel(shared.site.home).uncheck();
  await expect(approve).toBeDisabled();
  await window.getByLabel("Add a site").fill("maps.example");
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(window.locator(".problem")).toContainText("in full");
  expect((await shared.kavach.ask({ do: "status" })).pass).toBe(undefined);
  await window.getByLabel("Add a site").fill("https://maps.example");
  await press(window, "Approve");
  expect(await result).toMatchObject({ status: "approved", pass: { sites: ["https://maps.example"] } });
});

test("a request that can't be right isn't shown to you", async () => {
  expect(await request({ sites: ["shop.example"] })).toEqual(refuse("bad_pass"));
  expect(await request({ logins: ["bank"] })).toEqual(refuse("unknown_secret"));
  expect(await request({ details: ["MY_PHONE"] })).toEqual(refuse("unknown_secret"));
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("you take longer than one call", async () => {
  const first = request();
  const window = await approvalWindow(shared.kavach);
  await openEdit(window);
  await window.getByLabel("MY_EMAIL").uncheck();
  expect(await first).toEqual(waiting);
  expect(await shared.agent.call("open_page", { address: shared.site.home })).toEqual(refuse("pass_waiting"));
  expect(shared.site.visits("/")).toBe(0);

  const second = request();
  await window.waitForTimeout(1500);
  await expect(window.getByLabel("MY_EMAIL")).not.toBeChecked(); // still the same question
  await press(window, "Approve");
  expect(await second).toEqual(approved({ ...terms(), details: ["MY_NAME"] }));
});

test("you answer between two calls", async () => {
  expect(await request()).toEqual(waiting);
  const window = await approvalWindow(shared.kavach);
  await openEdit(window);
  await window.getByLabel("MY_EMAIL").uncheck();
  await press(window, "Approve");
  await noWindow();
  // The answer is what you chose, and what you took out isn't asked for again.
  expect(await request()).toEqual(approved({ ...terms(), details: ["MY_NAME"] }));

  await shared.kavach.ask({ do: "stop_pass" });
  expect(await request()).toEqual(waiting);
  await press(await approvalWindow(shared.kavach), "Refuse");
  await noWindow();
  expect(await request()).toEqual(refuse("declined"));
  expect(await request()).toEqual(waiting); // that answer was given, so this one is new
});

test("a pass you stopped isn't handed out again by an answer that comes late", async () => {
  expect(await request()).toEqual(waiting);
  await press(await approvalWindow(shared.kavach), "Approve");
  await noWindow();
  await shared.kavach.ask({ do: "stop_pass" });
  expect(await request()).toEqual(refuse("pass_ended"));
});

test("the question goes away after its whole time", async () => {
  test.setTimeout(60_000);
  expect(await request()).toEqual(waiting);
  expect(await request()).toEqual(waiting);
  expect(await request()).toEqual(refuse("no_answer")); // 15 seconds in these tests, and 10 minutes for you
  await noWindow();
});

test("refused, closed or locked means no pass", async () => {
  const refused = request();
  await press(await approvalWindow(shared.kavach), "Refuse");
  expect(await refused).toEqual(refuse("declined"));
  await noWindow();

  const closed = request();
  await (await approvalWindow(shared.kavach)).close();
  expect(await closed).toEqual(refuse("declined"));

  expect(await request()).toEqual(waiting);
  await approvalWindow(shared.kavach);
  await shared.kavach.ask({ do: "lock" }); // while no call is waiting
  await noWindow();
  expect(await request()).toEqual(refuse("locked"));
  await shared.kavach.unlock();
  expect((await shared.kavach.ask({ do: "status" })).pass).toBe(undefined);

  const locked = request(); // a new question, and not the old answer
  await approvalWindow(shared.kavach);
  await shared.kavach.ask({ do: "lock" });
  expect(await locked).toEqual(refuse("locked"));
  await noWindow();
});

test("a second request shows only what it adds", async () => {
  await shared.givePass({ logins: ["shop"] });
  const { home, otherSite } = shared.site;
  const more = request({ sites: [home, otherSite], details: ["MY_NAME"], minutes: 5 });
  const window = await approvalWindow(shared.kavach);
  await expect(question(window).locator("h2").first()).toHaveText("Add this to the pass?");
  await expect(question(window)).toContainText(otherSite);
  await expect(question(window)).toContainText("MY_NAME");
  await expect(question(window)).not.toContainText(home);
  await expect(question(window)).not.toContainText("shop");
  await press(window, "Yes");
  const all = { ...terms(), details: ["MY_NAME"] };
  expect(await more).toEqual(approved(all)); // and still 30 minutes
  await noWindow();

  expect(await request({ sites: [home], logins: [], details: [], minutes: 1 })).toEqual(approved(all)); // nothing gets less
  const refused = request();
  await press(await approvalWindow(shared.kavach), "No");
  expect(await refused).toEqual(refuse("declined"));
  expect((await shared.kavach.ask({ do: "status" })).pass).toMatchObject(all);
});

test("one more login during a pass asks only about that, even in a request for a whole new pass", async () => {
  const { home } = shared.site;
  await shared.givePass({ details: ["MY_NAME"] });
  await noWindow();
  const more = request({ goal: "Something else", sites: [home], details: ["MY_NAME"], forms: true, messages: true, minutes: 120 });
  const window = await approvalWindow(shared.kavach);
  await expect(question(window)).toHaveText(/^Add to your passlogin “shop”not in the pass yetAdd this to the pass\?Login: shopScroll down to read all of itYesNoStop nowNo answer in 90 seconds counts as no\.$/);
  await press(window, "Yes");
  expect(await more).toEqual(approved({ ...terms(), sites: [home], details: ["MY_NAME"] })); // no forms, no messages, 30 minutes
  expect((await shared.kavach.ask({ do: "status" })).pass).toMatchObject({ goal: "Buy the blue kettle" });
});

test("a page can't approve a pass", async () => {
  await shared.open("/click");
  const panel = await shared.kavach.openPanel();
  const result = request();
  await expect(question(panel)).toBeVisible();
  // Runs in the page as Kavach's own content script would. It even knows which question is open.
  const answers = await panel.evaluate(async (terms) => {
    const { question } = await chrome.runtime.sendMessage({ do: "status" });
    const [tab] = await chrome.tabs.query({ url: "http://localhost/*" });
    const [run] = await chrome.scripting.executeScript({
      target: { tabId: tab!.id! },
      args: [question.id, terms],
      func: (id, terms) => Promise.all([
        chrome.runtime.sendMessage({ do: "answer", id, yes: true, terms }).catch(() => null),
        chrome.runtime.sendMessage({ do: "continue_without_pass" }).catch(() => null),
      ]),
    });
    return run!.result;
  }, terms());
  expect(answers).toEqual([null, null]);
  await question(panel).getByRole("button", { name: "Refuse" }).click();
  expect(await result).toEqual(refuse("declined"));
  expect((await shared.kavach.ask({ do: "status" })).pass).toBe(undefined);
});
