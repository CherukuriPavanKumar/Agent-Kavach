import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, shareKavach } from "./shared.ts";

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
  await (await approvalWindow(shared.kavach)).getByRole("button", { name: "No" }).click();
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

test("a link for a new tab stays in the Kavach tab", async () => {
  await open("/click");
  const before = shared.kavach.context.pages().length;
  expect(await click("Orders in a new tab")).toEqual(clicked(true));
  expect((await read()).title).toBe("Orders");
  expect(shared.kavach.context.pages().length).toBe(before);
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
