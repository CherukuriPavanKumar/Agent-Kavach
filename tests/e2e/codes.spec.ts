// One-time codes: typed from the vault, only where they belong, and never shown to the agent.
import { test, expect } from "@playwright/test";
import { codeAt, parseCodeKey, periodAt } from "../../extension/worker/totp.ts";
import { refuse } from "../../shared/refusals.ts";
import { approvalWindow, openTab, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill, valueOf } = shared;

const KEY = "JBSWY3DPEHPK3PXP";
const key = parseCodeKey(KEY)!;
const CODE = "{{vault:shop.code}}";
const typed = { ok: true, tool: "fill", filled: 1 };

/** The code of now, and its neighbours, because a period can end during a test. */
const codesNow = () => Promise.all([-1, 0, 1].map((step) => codeAt(key, periodAt(key, Date.now()) + step)));

test.beforeEach(async () => {
  const login = { name: "shop", sites: [shared.site.home], username: "priya@example.com", password: "S3cret!pass-word", code: KEY };
  await shared.kavach.ask({ do: "save_login", login });
});

test("types the code, and the agent sees only that the field is filled", async () => {
  await open("/code");
  expect(await fill({ "Verification code": CODE })).toEqual(typed);
  const codes = await codesNow();
  expect(codes).toContain(await valueOf("#otp"));
  expect((await read()).items).toContainEqual({ type: "field", id: expect.any(Number), label: "Verification code", state: "filled" });

  const sending = click("Verify"); // sending it follows the normal rules
  await press(await approvalWindow(shared.kavach), "Yes");
  expect(await sending).toMatchObject({ ok: true });
  expect(codes).toContain(shared.site.codes()[0]);
  for (const code of codes) expect(shared.agent.rawOutput() + shared.agent.stderr()).not.toContain(code);
});

test("a code goes only into a code field, on its login's own site", async () => {
  await open("/code-others");
  for (const label of ["Search", "Phone", "Promo code", "Notes", "Password", "Digit one", "Digit two"]) {
    expect(await fill({ [label]: CODE }), label).toEqual(refuse("wrong_field"));
  }
  await open(`${shared.site.otherSite}/code`);
  expect(await fill({ "Verification code": CODE })).toEqual(refuse("wrong_site"));
  await open(`${shared.site.otherSite}/code-framed`);
  expect(await fill({ "Verification code": CODE })).toEqual(refuse("other_site_frame"));
  expect(shared.site.codes()).toEqual([]);
});

test("a login without a code key has no code", async () => {
  const login = { name: "bank", sites: [shared.site.home], username: "priya", password: "An0ther!pass" };
  await shared.kavach.ask({ do: "save_login", login });
  await open("/code");
  expect(await fill({ "Verification code": "{{vault:bank.code}}" })).toEqual(refuse("unknown_secret"));
});

test("a page that repeats the code shows [PASSWORD], also after its time is over", async () => {
  await open("/code-repeats");
  await fill({ "Verification code": CODE });
  const code = await valueOf("#otp");
  const texts = async () => (await read()).items.flatMap((item) => (item.type === "text" ? [item.text] : []));
  expect(await texts()).toEqual(["Enter your code", "You typed [PASSWORD]", "Or [PASSWORD]"]);

  // As if it had been typed ten minutes ago, with the code of that time still on the page.
  const old = await codeAt(key, periodAt(key, Date.now() - 600_000));
  const panel = await shared.kavach.openPanel();
  await panel.evaluate(async () => {
    const { filledCodes } = await chrome.storage.session.get("filledCodes") as { filledCodes: { period: number }[] };
    await chrome.storage.session.set({ filledCodes: filledCodes.map((one) => ({ ...one, period: one.period - 20 })) });
  });
  await panel.close();
  await shared.kavach.context.pages().find((page) => page.url().endsWith("/code-repeats"))!.evaluate((old) => {
    document.querySelector("#out")!.textContent = `You typed ${old}`;
    document.querySelector("#spaced")!.textContent = "";
  }, old);
  expect(await texts()).toEqual(["Enter your code", "You typed [PASSWORD]"]);
  expect(shared.agent.rawOutput()).not.toContain(code);
  expect(shared.agent.rawOutput()).not.toContain(old);
});

test("the panel warns that codes beside passwords are weaker, and never shows the key", async () => {
  const panel = await shared.kavach.openPanel();
  const form = panel.getByRole("form", { name: "Login", exact: true });
  await openTab(panel, "Vault");
  await expect(form).toContainText("convenient but weaker");
  await expect(panel.locator("#logins li")).toContainText("One-time codes: ••••••");
  await panel.locator("#logins").getByRole("button", { name: "Edit" }).click();
  await expect(form.getByLabel("Username")).toHaveValue("priya@example.com");
  expect(await panel.evaluate((key) => document.documentElement.outerHTML.includes(key), KEY)).toBe(false);
  expect(await form.getByLabel("Setup key for one-time codes").inputValue()).toBe("");
  await form.getByLabel("Setup key for one-time codes").fill("not a key");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.locator(".problem")).toContainText("setup key");
  await form.getByLabel("Setup key for one-time codes").fill("");
  await form.getByLabel("Remove the saved setup key").check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(panel.locator("#logins li")).not.toContainText("One-time codes");
});
