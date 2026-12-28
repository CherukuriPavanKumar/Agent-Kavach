import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, fill, valueOf } = shared;
const filled = (count: number) => ({ ok: true, tool: "fill", filled: count });
const approved = (count: number) => ({ ...filled(count), approved: true }); // you were asked, and said yes

const form = { "Your email": "[MY_EMAIL]", "Your name": "[MY_NAME]", "Your phone": "[MY_PHONE]" };
const values = ["priya@example.com", "Priya Sharma", "+91 98765 43210"];
const typed = async () => [await valueOf("#email"), await valueOf("#name"), await valueOf("#phone")];

test.beforeEach(async () => {
  for (const [i, kind] of (["EMAIL", "NAME", "PHONE"] as const).entries()) {
    await shared.kavach.ask({ do: "save_detail", detail: { kind, values: [values[i]!] } });
  }
});

async function answer(name: "Yes" | "No") {
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#question")).toBeVisible(); // the window opens a moment before it knows the question
  const text = await window.locator("#question").innerText();
  await press(window, name);
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  return text;
}

test("one prompt for a whole form, and a yes is remembered until the vault locks", async () => {
  await open("/contact");
  const first = fill(form);
  const text = await answer("Yes");
  for (const part of [...values, shared.site.home]) expect(text).toContain(part);
  expect(await first).toEqual(approved(3));
  expect(await typed()).toEqual(values);

  await open("/contact");
  expect(await fill(form)).toEqual(filled(3)); // no prompt
  expect(approvalPages(shared.kavach)).toEqual([]);

  await open(`${shared.site.otherSite}/contact`); // the yes was for one site
  const elsewhere = fill({ "Your name": "[MY_NAME]" });
  expect(await answer("No")).toContain(shared.site.otherSite);
  expect(await elsewhere).toEqual(refuse("declined"));

  await shared.kavach.ask({ do: "lock" });
  await shared.kavach.unlock();
  const visit = open("/contact"); // after a lock, any site that was read counts as private
  expect(await answer("Yes")).toContain(shared.site.otherSite);
  await visit;
  const again = fill(form);
  await answer("Yes");
  expect(await again).toEqual(approved(3));
  for (const value of values) expect(shared.agent.rawOutput()).not.toContain(value);
});

test("no fills nothing, and neither does no answer", async () => {
  await open("/contact");
  const no = fill({ ...form, "Your name": "typed by the agent" });
  const text = await answer("No");
  expect(text).not.toContain("typed by the agent"); // only your own values are asked about
  expect(await no).toEqual(refuse("declined"));
  expect(await fill(form)).toEqual(refuse("no_answer"));
  expect(await typed()).toEqual(["", "", ""]);

  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#record > li").first()).toContainText("you didn't answer");
});

test("a yes covers only the value you saw", async () => {
  await open("/contact");
  const first = fill({ "Your name": "[MY_NAME]" });
  await answer("Yes");
  expect(await first).toEqual(approved(1));

  await shared.kavach.ask({ do: "save_detail", detail: { label: "MY_NAME", kind: "NAME", values: ["Someone Else"] } });
  const second = fill({ "Your name": "[MY_NAME]" });
  expect(await answer("Yes")).toContain("Someone Else");
  expect(await second).toEqual(approved(1));
  expect(await valueOf("#name")).toBe("Someone Else");
});

test("a value from one site also asks before it goes to another", async () => {
  await open("/contact");
  await open(`${shared.site.otherSite}/scripted`);
  const result = fill({ City: "[EMAIL_1]" });
  expect(await answer("Yes")).toContain("help@shop.example");
  expect(await result).toEqual(approved(1));
});

test("doesn't ask when something else is wrong", async () => {
  await open("/contact");
  expect(await fill({ ...form, "Your phone": "[EMAIL_9]" })).toEqual(refuse("unknown_secret"));
  const page = await open("/contact-framed");
  const id = page.items.flatMap((item) => (item.type === "field" ? [item.id] : []))[0]!;
  expect(await shared.agent.call("fill", { fields: [{ id, value: "[MY_EMAIL]" }] })).toEqual(refuse("other_site_frame"));
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("a form that changed while waiting gets nothing", async () => {
  await open("/contact");
  const result = fill(form);
  await approvalWindow(shared.kavach);
  const page = shared.kavach.context.pages().find((page) => page.url().endsWith("/contact"))!;
  await page.evaluate(() => (document.querySelector<HTMLInputElement>("#phone")!.type = "password"));
  await answer("Yes");
  expect(await result).toEqual(refuse("stale_id"));
  expect(await typed()).toEqual(["", "", ""]);
});
