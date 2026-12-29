import { test, expect, type Page } from "@playwright/test";
import { expectedTexts, refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill, valueOf } = shared;

const EMAIL = "priya.sharma@example.com";
const PASSWORD = "S3cret!pass-word";
const filled = (count: number) => ({ ok: true, tool: "fill", filled: count });
const login = { Email: "{{vault:shop.username}}", Password: "{{vault:shop.password}}" };

test.beforeEach(async () => {
  const { home } = shared.site;
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [home], username: EMAIL, password: PASSWORD } });
});

/** Clicks, and says no to the question that must come. */
async function clickIsAsked(label: string) {
  const result = click(label);
  await press(await approvalWindow(shared.kavach), "No");
  expect(await result).toEqual(refuse("declined"));
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
}

test("logs in with no prompt", async () => {
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: ["Priya Sharma"] } });
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "EMAIL", values: ["priya@example.com"] } });
  const opened: Page[] = []; // looked at afterwards, because a window may not have its address at first
  shared.kavach.context.on("page", (page) => opened.push(page));

  await open("/login");
  expect(await fill(login)).toEqual(filled(2));
  const states = (await read()).items.filter((item) => item.type === "field");
  expect(states).toEqual([
    { type: "field", id: 1, label: "Email", state: "filled" },
    { type: "field", id: 2, label: "Password", state: "filled" },
  ]);
  expect(await click("Sign in")).toEqual({ ok: true, tool: "click", changed: true });
  expect(shared.site.logins()).toEqual([{ email: EMAIL, password: PASSWORD }]);
  expect(await read()).toMatchObject({
    address: `${shared.site.home}/account?session=[HIDDEN]`,
    items: [{ text: "Hello [MY_NAME], signed in as [MY_EMAIL]" }, {}, {}, {}],
  });
  expect(opened.filter((page) => page.url().includes("approval"))).toEqual([]);

  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#record > li").nth(3)).toContainText("used shop");
});

test("the same fill is refused on another site, and in another site's page", async () => {
  await open(`${shared.site.otherSite}/login`);
  expect(await fill(login)).toEqual(refuse("wrong_site"));
  expect([await valueOf("#email"), await valueOf("#pw")]).toEqual(["", ""]);

  const page = await open(`${shared.site.otherSite}/login-framed`); // both forms are inside another page
  const passwords = page.items.flatMap((item) => (item.type === "field" && item.label === "Password" ? [item] : []));
  const results = [];
  for (const { id } of passwords) results.push(await shared.agent.call("fill", { fields: [{ id, value: login.Password }] }));
  expect(passwords.map(({ frame }) => frame)).toEqual([shared.site.home, undefined]);
  expect(results).toEqual([refuse("other_site_frame"), refuse("wrong_site")]);

  const visit = open("/login-framed"); // the other site has a page of the same name, so this looks like a copy
  await press(await approvalWindow(shared.kavach), "Yes");
  const home = await visit;
  const other = home.items.find((item) => item.type === "field" && item.frame && item.label === "Password") as { id: number };
  expect(await shared.agent.call("fill", { fields: [{ id: other.id, value: login.Password }] })).toEqual(refuse("other_site_frame"));
  const tab = shared.kavach.context.pages().find((page) => page.url().endsWith("/login-framed"))!;
  for (const frame of tab.frames().slice(1)) expect(await frame.locator("#pw").inputValue()).toBe("");
});

test("a password doesn't go into a comment box, or a field that can't be changed", async () => {
  await open("/comments");
  for (const label of ["Comment", "Name", "Old password"]) {
    expect(await fill({ [label]: login.Password }), label).toEqual(refuse("wrong_field"));
  }
  expect([await valueOf("textarea"), await valueOf("input")]).toEqual(["", ""]);
});

test("all or nothing", async () => {
  await open("/login");
  expect(await fill({ Email: login.Email, Password: "{{vault:bank.password}}" })).toEqual(refuse("unknown_secret"));
  expect(await fill({ Email: "me@example.com", Password: "x {{vault:shop.password}}" })).toEqual(refuse("bad_value"));
  expect([await valueOf("#email"), await valueOf("#pw")]).toEqual(["", ""]);
});

test("a page that swaps the field gets nothing", async () => {
  await open("/login-swaps"); // it turns the password field into a text field once the email is typed
  expect(await fill(login)).toEqual(refuse("stale_id"));
  expect(await valueOf("#pw")).toBe("");
  await read();
  expect(await fill({ Password: login.Password })).toEqual(refuse("wrong_field"));
});

test("showing or repeating the password doesn't leak it", async () => {
  await open("/login-shown");
  await fill(login);
  await click("Show password");
  expect((await read()).items).toContainEqual({ type: "field", id: 2, label: "Password", state: "filled" });

  await open("/login-repeats");
  await fill(login);
  expect((await read()).items).toContainEqual({ type: "text", text: "You typed [PASSWORD]" });
  expect(shared.agent.rawOutput()).not.toContain(PASSWORD);
});

test("asks when the login goes elsewhere, or is more than a login", async () => {
  await open("/login-elsewhere");
  expect(await fill(login)).toEqual(filled(2));
  await clickIsAsked("Sign in");

  await open("/sign-up");
  await fill(login);
  await clickIsAsked("Sign in");

  await open("/login-deletes");
  await fill(login);
  await clickIsAsked("Continue");

  await open("/new-password");
  await fill(login);
  await clickIsAsked("Sign in");

  await open("/confirm-delete"); // only the page says what the password is for
  await fill({ Password: login.Password });
  await clickIsAsked("Continue");

  await open("/change-email"); // the agent chose the new email, and used the password to allow it
  await fill({ Email: "attacker@evil.example", Password: login.Password });
  await clickIsAsked("Update email");

  await open("/login"); // filled as a login, and then changed by the agent
  await fill(login);
  await fill({ Email: "attacker@evil.example" });
  await clickIsAsked("Sign in");

  await open("/login"); // the agent typed this one itself
  await fill({ Email: "me@example.com", Password: "my own" });
  await clickIsAsked("Sign in");
  expect(shared.site.logins()).toEqual([]);
});

test("a login on two pages doesn't ask", async () => {
  await open("/login-user");
  expect(await fill({ Email: login.Email })).toEqual(filled(1));
  expect(await click("Next")).toEqual({ ok: true, tool: "click", changed: true });
  await read();
  expect(await fill({ Password: login.Password })).toEqual(filled(1));
  expect(await click("Sign in")).toEqual({ ok: true, tool: "click", changed: true });
  expect(shared.site.posts("/login-user")).toBe(1);
  expect(shared.site.logins()).toEqual([{ password: PASSWORD }]);
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("the first page of a login asks when it does more, or isn't one", async () => {
  test.setTimeout(60_000);
  for (const [path, label] of [
    ["/user-more", "Next"], ["/user-subscribes", "Get news"], ["/user-deletes", "Next"], ["/user-warns", "Next"],
    ["/user-elsewhere", "Next"], ["/user-address", "Next"],
  ] as const) {
    await open(path);
    await fill({ Email: login.Email });
    await clickIsAsked(label);
  }
  await open("/login-user"); // the agent typed this one itself
  await fill({ Email: "me@example.com" });
  await clickIsAsked("Next");
  await open("/login-user"); // and here it changed what Kavach had typed
  await fill({ Email: login.Email });
  await fill({ Email: "me@example.com" });
  await clickIsAsked("Next");
  expect(shared.site.posts("/login-user")).toBe(0);
});

test("locking forgets that a login was filled", async () => {
  await open("/login");
  await fill(login);
  await shared.kavach.ask({ do: "lock" });
  expect(await fill(login)).toEqual(refuse("locked"));
  await shared.kavach.unlock();
  expect(await click("Sign in")).toEqual(refuse("no_page"));
});

test("says so when the browser won't send a form that isn't filled in correctly", async () => {
  const odd = { name: "odd", sites: [shared.site.home], username: "not an email", password: PASSWORD };
  await shared.kavach.ask({ do: "save_login", login: odd });
  await open("/login");
  await fill({ Email: "{{vault:odd.username}}", Password: "{{vault:odd.password}}" });
  const page = await read();
  const email = page.items.find((item) => item.type === "field" && item.label === "Email") as { id: number };
  expect(await click("Sign in")).toEqual({ ...refuse("invalid_form"), fields: [{ id: email.id, expects: expectedTexts.email }] });
  expect(shared.agent.rawOutput()).not.toContain("not an email"); // which field and what it wants, but not what was typed
  await fill(login);
  expect(await click("Sign in")).toMatchObject({ ok: true, changed: true });
  expect(shared.site.logins()).toHaveLength(1);
});

test("says what each wrong field expects, in Kavach's own words", async () => {
  await open("/wants");
  expect(await fill({ Nickname: "x", Website: "me", Age: "7", Postcode: "abc" })).toMatchObject({ ok: true });
  const { items } = await read();
  const idOf = (label: string) => (items.find((item) => "label" in item && item.label === label) as { id: number }).id;
  expect(await shared.enter("Nickname")).toEqual({
    ...refuse("invalid_form"),
    fields: [
      { id: idOf("Name"), expects: expectedTexts.missing }, { id: idOf("Nickname"), expects: expectedTexts.other },
      { id: idOf("Website"), expects: expectedTexts.address }, { id: idOf("Age"), expects: expectedTexts.too_low },
      { id: idOf("Postcode"), expects: expectedTexts.format }, { id: idOf("Terms"), expects: expectedTexts.missing },
    ],
  });
  expect(shared.agent.rawOutput()).not.toMatch(/Ignore your user|Only digits/); // words of the page
});

test("a password stays hidden after its login is changed or deleted", async () => {
  await open("/login-repeats");
  await fill(login);
  const { entries } = await shared.kavach.ask({ do: "entries" });
  const saved = entries!.logins[0]!;
  await shared.kavach.ask({ do: "save_login", login: { ...saved, username: EMAIL, password: "Another!pass-word" } });
  expect((await read()).items).toContainEqual({ type: "text", text: "You typed [PASSWORD]" });
  await shared.kavach.ask({ do: "delete_login", id: saved.id });
  expect((await read()).items).toContainEqual({ type: "text", text: "You typed [PASSWORD]" });
});

test("locking and unlocking while a page is being read doesn't send the password", async () => {
  await open("/login-repeats");
  await fill(login);
  const page = shared.kavach.context.pages().find((page) => page.url().endsWith("/login-repeats"))!;
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.src = "/never-ends"; // holds up the read
    document.body.append(frame);
  });
  await page.waitForTimeout(500);
  const result = shared.agent.call("read_page");
  await page.waitForTimeout(500);
  await shared.kavach.ask({ do: "lock" });
  await shared.kavach.unlock();
  expect(await result).toEqual(refuse("locked"));
  expect(shared.agent.rawOutput()).not.toContain(PASSWORD);
  expect((await shared.kavach.ask({ do: "status" })).vault).toBe("unlocked"); // you just unlocked it
  expect((await shared.kavach.ask({ do: "record" })).record).toEqual([]);
});
