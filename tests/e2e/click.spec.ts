import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click } = shared;
const clicked = (changed: boolean) => ({ ok: true, tool: "click", changed });

test("clicks a link or a harmless button without asking", async () => {
  await open("/click");
  expect(await click("Show more")).toEqual(clicked(true));
  expect((await read()).items).toContainEqual({ type: "text", text: "More is here" });
  expect(await click("Close")).toMatchObject({ ok: true });
  expect(await click("Orders")).toEqual(clicked(true));
  expect((await read()).title).toBe("Orders");
  await open("/click");
  expect(await click("Search")).toEqual(clicked(true));
  expect((await read()).address).toBe(`${shared.site.home}/orders?q=[HIDDEN]`);
  await open("/click");
  expect(await click("Slow page")).toEqual(clicked(true)); // waits for it
  expect((await read()).title).toBe("Slow");
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("field names can't hide where a form goes", async () => {
  await open("/clobber");
  const result = click("Search"); // looks like a plain search, but it sends a POST
  await press(await approvalWindow(shared.kavach), "No");
  expect(await result).toEqual(refuse("declined"));
});

test("a page that never stops moving", async () => {
  await open("/ticker");
  const started = Date.now();
  expect(await click("Show more")).toEqual(clicked(true));
  expect(Date.now() - started).toBeLessThan(6000);
  expect(await click("Orders")).toEqual(clicked(true)); // its number still works, without a new read
  expect((await read()).title).toBe("Orders");
});

test("says when nothing happened, and doesn't try again", async () => {
  await open("/click");
  expect(await click("Nothing to see")).toEqual(clicked(false));
  expect(shared.site.posts("/clicked")).toBe(1);
});

test("a link for a new tab opens a second Kavach tab", async () => {
  await open("/click");
  const before = shared.kavach.context.pages().length;
  expect(await click("Orders in a new tab")).toEqual({ ...clicked(true), newTab: { id: 2, from: 1 } });
  expect((await read()).title).toBe("Orders");
  expect(shared.kavach.context.pages().length).toBe(before + 1);
});

test("refuses what can't be clicked", async () => {
  const page = await open("/click");
  expect(await click("Name")).toEqual(refuse("wrong_kind"));
  expect(await click("Switched off")).toEqual(refuse("wrong_kind"));
  expect(await shared.agent.call("click", { id: 9999 })).toEqual(refuse("stale_id"));
  const old = page.items.flatMap((item) => (item.type === "link" ? [item.id] : []))[0]!;
  await open("/click");
  expect(await shared.agent.call("click", { id: old })).toEqual(refuse("stale_id"));
});

test("notices changes in fields and buttons, not only in text", async () => {
  await open("/states");
  expect(await click("Add one")).toEqual(clicked(true));
  expect(await shared.valueOf("#quantity")).toBe("2");
  expect(await click("Like")).toEqual(clicked(true));
  expect(await click("Like")).toEqual(clicked(false)); // it was already on
});

test("a page that stops answering doesn't hold up everything", async () => {
  test.setTimeout(60_000);
  await open("/dialog");
  const page = shared.kavach.context.pages().find((page) => page.url().endsWith("/dialog"))!;
  let dismiss = () => {};
  page.on("dialog", (dialog) => (dismiss = () => void dialog.dismiss())); // left open, as in a real browser
  expect(await click("Show note")).toMatchObject({ ok: true });
  const started = Date.now();
  expect(await click("Orders")).toEqual(refuse("not_answering"));
  expect(Date.now() - started).toBeLessThan(8000);
  dismiss();
  expect((await read()).title).toBe("Dialog"); // the late click didn't happen
  expect(await click("Orders")).toEqual(clicked(true));
});

test("asks for buttons in disguise", async () => {
  await open("/odd-buttons");
  for (const label of ["More", "Permanently delete", "Now delete it"]) {
    const result = click(label);
    await press(await approvalWindow(shared.kavach), "No");
    expect(await result, label).toEqual(refuse("declined"));
    await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  }
});

test("a page's script doesn't act on a message that comes too late", async () => {
  await open("/states");
  const panel = await shared.kavach.openPanel();
  const send = (message: object, until: number) =>
    panel.evaluate(async (message) => {
      const [tab] = await chrome.tabs.query({ url: "http://localhost/*" });
      return chrome.tabs.sendMessage(tab!.id!, message).catch(() => null);
    }, { ...message, until });
  const later = Date.now() + 60_000;
  const localIds = Array.from({ length: 6 }, (_, i) => i + 1);
  const targets = await Promise.all(localIds.map((localId) => send({ do: "describe_click", localId }, later)));
  const at = targets.findIndex((target) => target?.label === "Add one");
  const message = { do: "click", localId: localIds[at], expected: targets[at] };
  await send(message, Date.now() - 1);
  expect(await shared.valueOf("#quantity")).toBe("1");
  expect(await send(message, later)).toBe(true);
  expect(await shared.valueOf("#quantity")).toBe("2"); // so it was only the time
  await panel.close();
});

test("finds danger signs around a form", async () => {
  const panel = await shared.kavach.openPanel();
  /** What Kavach's script in the page says about its "Continue" button. */
  const facts = () => panel.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "http://localhost/*" });
    for (let localId = 1; localId < 10; localId++) {
      const message = { do: "describe_click", localId, until: Date.now() + 5000 };
      const target = await chrome.tabs.sendMessage(tab!.id!, message).catch(() => null);
      if (target?.label === "Continue") return { around: target.around, message: target.message, passwords: target.passwordFields };
    }
    throw new Error("There is no such button");
  });
  const none = { around: [] as string[], message: false, passwords: 0 };
  for (const [page, expected] of [
    ["title", { around: ["paying"] }], ["heading", { around: ["deleting"] }], ["legend", { around: ["security"] }],
    ["name", { around: ["deleting"] }], ["before", { around: ["deleting"] }], ["inside", { around: ["security"] }],
    ["address", { around: ["deleting"] }], ["card", { around: ["paying"] }], ["password", { around: ["security"], passwords: 1 }],
    ["text-box", { message: true }], ["editor", { message: true }], ["script", { around: ["paying"], message: true }],
    ["far-before", {}], ["after", {}], ["hidden-box", {}], ["link", {}],
  ] as const) {
    await open(`/signs-${page}`);
    expect(await facts(), page).toEqual({ ...none, ...expected });
  }
});
