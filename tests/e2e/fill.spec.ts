import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { idOf, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, fill, valueOf } = shared;
const filled = (count: number) => ({ ok: true, tool: "fill", filled: count });

const item = async (label: string) => (await read()).items.find((item) => "label" in item && item.label === label);

test("types into a form that is run by a script", async () => {
  await open("/scripted");
  expect(await fill({ City: "Pune" })).toEqual(filled(1));
  expect((await read()).items).toContainEqual({ type: "text", text: "City is Pune" });
});

test("says whether text the agent typed is still there", async () => {
  await open("/all-fields");
  const text = { Nickname: "Pri", Capitals: "abc", Notes: "Two\nlines", Birthday: "2000-01-31", Secret: "guess", Message: "Hello" };
  expect(await fill(text)).toEqual(filled(6));
  expect(await item("Nickname")).toMatchObject({ state: "filled", matchesTyped: true });
  expect(await item("Notes")).toMatchObject({ matchesTyped: true });
  expect(await item("Birthday")).toMatchObject({ matchesTyped: true });
  expect(await item("Message")).toMatchObject({ matchesTyped: true });
  expect(await item("Capitals")).toMatchObject({ matchesTyped: false }); // the page changed it
  expect(await item("Secret")).not.toHaveProperty("matchesTyped");
  expect(await valueOf("textarea")).toBe("Two\nlines");
  expect(await valueOf("input[type=password]")).toBe("guess");

  expect(await fill({ Nickname: "" })).toEqual(filled(1));
  expect(await item("Nickname")).toMatchObject({ state: "empty", matchesTyped: true });
});

test("sets checkboxes and dropdowns", async () => {
  await open("/all-fields");
  expect(await fill({ Terms: true, Fast: true, "Send to": "[EMAIL_1]" })).toEqual(filled(3));
  expect(await item("Terms")).toMatchObject({ checked: true });
  expect(await item("Fast")).toMatchObject({ checked: true });
  expect(await item("Send to")).toMatchObject({ selected: "[EMAIL_1]" });
  expect(await valueOf("select")).toBe("help@shop.example");
  expect(await fill({ Terms: false })).toEqual(filled(1));
  expect(await item("Terms")).toMatchObject({ checked: false });
});

test("refuses values that don't fit", async () => {
  const page = await open("/all-fields");
  const wrong: Record<string, string | boolean>[] = [
    { "Send to": "Somebody" }, { "Send to": "Old one" }, { "Send to": true }, { Terms: "yes" }, { Fast: false },
    { Nickname: true }, { Birthday: "tomorrow" }, { File: "/etc/passwd" }, { Fixed: "new" },
  ];
  for (const values of wrong) expect(await fill({ Nickname: "x", ...values }), JSON.stringify(values)).toEqual(refuse("wrong_kind"));
  expect(await valueOf("input")).toBe(""); // nothing else was filled either
  expect(await shared.agent.call("fill", { fields: [{ id: 999, value: "x" }] })).toEqual(refuse("stale_id"));
  await open("/click");
  expect(await fill({ Orders: "x" })).toEqual(refuse("wrong_kind"));
  expect(await shared.agent.call("fill", { fields: [{ id: idOf(page, "Nickname"), value: "x" }] })).toEqual(refuse("stale_id"));
});

test("a label can be typed on the site it came from, and only there", async () => {
  await open("/contact");
  expect(await fill({ "Your email": "[EMAIL_1]" })).toEqual(filled(1));
  expect(await valueOf("#email")).toBe("help@shop.example");
  expect(await item("Your email")).toEqual({ type: "field", id: 1, label: "Your email", state: "filled" });
  expect(await fill({ "Your email": "[EMAIL_7]" })).toEqual(refuse("unknown_secret"));
  expect(await fill({ "Your email": "[HIDDEN]" })).toEqual(refuse("unknown_secret"));

  await open(`${shared.site.otherSite}/all-fields`); // shows the same address, so it is known there too
  expect(await fill({ Nickname: "[EMAIL_1]" })).toEqual(filled(1));
});

test("a page without a site of its own gets no personal values", async () => {
  await open("/mail"); // shows the address in a sandboxed frame, whose site is "null"
  await open(`${shared.site.otherSite}/no-site`); // and so is this one's
  expect(await fill({ "Your email": "[EMAIL_1]" })).toEqual(refuse("other_site_frame"));
  expect(await valueOf("#email")).toBe("");
});

test("a field that now has another label gets nothing", async () => {
  await open("/scripted");
  const page = shared.kavach.context.pages().find((page) => page.url().endsWith("/scripted"))!;
  await page.evaluate(() => (document.querySelector("label")!.firstChild!.textContent = "Message to seller "));
  expect(await fill({ City: "Pune" })).toEqual(refuse("stale_id"));
});

test("fills checkboxes that a site has made itself", async () => {
  await open("/states");
  expect(await item("Gift wrap")).toMatchObject({ type: "checkbox", checked: false });
  expect(await fill({ "Gift wrap": true })).toEqual(filled(1));
  expect(await item("Gift wrap")).toMatchObject({ checked: true });
  expect(await fill({ "Gift wrap": true })).toEqual(filled(1)); // already so
  expect(await item("Gift wrap")).toMatchObject({ checked: true });
});

test("says there is no page when the tab has left it for one of Chrome's own", async () => {
  await open("/scripted");
  await shared.kavach.context.pages().find((page) => page.url().endsWith("/scripted"))!.goto("chrome://version");
  expect(await fill({ City: "Pune" })).toEqual(refuse("no_page"));
  expect(await shared.agent.call("click", { id: 1 })).toEqual(refuse("no_page"));
});
