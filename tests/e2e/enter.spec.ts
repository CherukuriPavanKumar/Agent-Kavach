import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, enter, fill } = shared;
const pressed = (changed: boolean) => ({ ok: true, tool: "press_enter", changed });

/** Presses Enter and answers the question that must come. Gives the question's text and the result. */
async function enterAsks(label: string, answer: "Yes" | "No") {
  const result = enter(label);
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#question")).toBeVisible();
  const text = await window.locator("#question").innerText();
  await press(window, answer);
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  return { text, result: await result };
}

test("Enter sends a search without asking", async () => {
  for (const label of ["Search orders", "Search with icon"]) {
    await open("/enter");
    await fill({ [label]: "blue kettle" });
    expect(await enter(label), label).toEqual(pressed(true));
    expect((await read()).address).toBe(`${shared.site.home}/orders?q=[HIDDEN]`);
  }
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("Enter works in a script's own search box", async () => {
  await open("/enter");
  await fill({ "Quick find": "kettle" });
  expect(await enter("Quick find")).toEqual(pressed(true));
  expect((await read()).items).toContainEqual({ type: "text", text: "Found kettle" });
});

test("Enter anywhere else follows the rules for the form's button", async () => {
  await open("/enter");
  const no = await enterAsks("Reason", "No");
  expect(no.text).toContain("“Delete account”");
  expect(no.text).toContain("Enter");
  expect(no.result).toEqual(refuse("declined"));
  expect(shared.site.posts("/delete")).toBe(0);
  expect((await enterAsks("Reason", "Yes")).result).toEqual({ ...pressed(true), approved: true });
  expect(shared.site.posts("/delete")).toBe(1);

  await open("/enter"); // a form without a button: the browser sends it if it has only one field
  expect((await enterAsks("Only one", "Yes")).result).toMatchObject({ ok: true, changed: true });
  expect(shared.site.posts("/continue")).toBe(1);
  await open("/enter");
  expect((await enterAsks("First", "Yes")).result).toMatchObject({ ok: true, changed: false });
  expect(shared.site.posts("/continue")).toBe(1);
});

test("Enter asks where only a script can know what it does", async () => {
  await open("/enter");
  const chat = await enterAsks("Chat", "No");
  expect(chat.text).toContain("“Chat”");
  expect(shared.site.posts("/clicked")).toBe(0);
  await enterAsks("Chat", "Yes");
  expect(shared.site.posts("/clicked")).toBe(1);
  // In a large text box, Enter starts a new line and sends nothing.
  await enterAsks("Long text", "Yes");
  await enterAsks("Switched off", "Yes");
  expect(shared.site.posts("/continue")).toBe(0);
});

test("a page that handles Enter itself, or changes the form because of it", async () => {
  await open("/enter");
  await enterAsks("Handled", "Yes");
  expect(await shared.valueOf("[aria-label=Handled]")).toBe("handled");
  await enterAsks("Changes its form", "Yes");
  expect(shared.site.posts("/continue") + shared.site.posts("/delete")).toBe(0);
});

test("Enter on a login Kavach filled", async () => {
  const login = { name: "shop", sites: [shared.site.home], username: "priya@example.com", password: "S3cret!pass-word" };
  await shared.kavach.ask({ do: "save_login", login });
  await open("/login");
  await fill({ Email: "{{vault:shop.username}}", Password: "{{vault:shop.password}}" });
  expect(await enter("Password")).toEqual(pressed(true));
  expect(shared.site.logins()).toEqual([{ email: login.username, password: login.password }]);
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("Enter only works in a field that is still there", async () => {
  const page = await open("/enter");
  expect(await enter("Orders")).toEqual(refuse("wrong_kind"));
  const old = page.items.flatMap((item) => (item.type === "field" ? [item.id] : []))[0]!;
  await open("/orders");
  expect(await shared.agent.call("press_enter", { id: old })).toEqual(refuse("stale_id"));
});
