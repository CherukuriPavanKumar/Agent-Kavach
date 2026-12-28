// Text from site A ("home") on its way to site B ("otherSite"), by typing and by address.
import { test, expect, type Page as BrowserPage } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, fill, click, givePass, valueOf } = shared;
const openPage = (address: string) => shared.agent.call("open_page", { address });
const question = (window: BrowserPage) => window.locator("#question");
const noWindow = () => expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
const filled = { ok: true, tool: "fill", filled: 1 };
const asked = { ...filled, approved: true };
const B = () => shared.site.otherSite;
const bothSites = () => ({ sites: [shared.site.home, B()] });
const aToB = () => ({ from: shared.site.home, to: B() });

type Button = Parameters<typeof press>[1];
/** Answers the question that must come, after checking what it says. */
async function answer(name: Button, ...words: string[]) {
  const window = await approvalWindow(shared.kavach);
  for (const word of words) await expect(question(window)).toContainText(word);
  await press(window, name);
  await noWindow();
}

/** Opens a page of B after A was read, which asks if A is private. */
async function goToB(path = "/contact") {
  const visit = openPage(`${B()}${path}`);
  await answer("Yes");
  expect(await visit).toMatchObject({ ok: true });
  return read();
}

test("private text by typing", async () => {
  await open("/parcels");
  await goToB();
  for (const text of ["order 58213", "my parcel is late"]) { // a copy, and the agent's own words about it
    const result = fill({ "Your name": text });
    await answer("No", `“${text}”`, shared.site.home, B());
    expect(await result).toEqual(refuse("declined"));
    expect(await valueOf("#name")).toBe("");
  }
  const result = fill({ "Your name": "my parcel is late" });
  await answer("Yes");
  expect(await result).toEqual(asked);
  expect(await valueOf("#name")).toBe("my parcel is late");
  const again = fill({ "Your name": "my parcel is late" }); // the yes was for once
  await answer("No");
  expect(await again).toEqual(refuse("declined"));
});

test("private text by address", async () => {
  await open("/parcels");
  for (const path of ["/orders?q=order%2058213", "/orders/my-parcel", "/", "/orders#%35%38213"]) {
    const result = openPage(`${B()}${path}`);
    await answer("No", `“${B()}${path}”`, shared.site.home);
    expect(await result, path).toEqual(refuse("declined"));
  }
  expect(shared.site.visits("/orders") + shared.site.visits("/orders/my-parcel") + shared.site.visits("/")).toBe(0);
  const encoded = openPage(`${B()}/orders?q=%35%38213`);
  await answer("No", "“http", "58213"); // you see what it says
  expect(await encoded).toEqual(refuse("declined"));
  const forwarded = openPage(`${shared.site.home}/go?to=${encodeURIComponent(`${B()}/orders?q=58213`)}`);
  await answer("No", B());
  expect(await forwarded).toEqual(refuse("declined"));
  expect(shared.site.visits("/go")).toBe(0);
  expect(await openPage(`${shared.site.home}/orders?q=58213`)).toMatchObject({ ok: true }); // to A itself
});

test("public text", async () => {
  await open("/account"); // nothing here says that you are logged in
  expect(await openPage(`${B()}/contact`)).toMatchObject({ ok: true });
  await read();
  expect(await fill({ "Your name": "My own words" })).toEqual(filled);
  const result = fill({ "Your name": "see order 58213" });
  await answer("No", "copied from", shared.site.home);
  expect(await result).toEqual(refuse("declined"));
  const address = openPage(`${B()}/orders?q=out-for-delivery-order-58213`);
  await answer("No", "copied from");
  expect(await address).toEqual(refuse("declined"));
  expect(shared.site.visits("/orders")).toBe(0);
});

test("a site is private after Kavach logged in there, whatever its pages say", async () => {
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [shared.site.home], username: "priya", password: "S3cret!pass" } });
  await open("/login");
  await fill({ Email: "{{vault:shop.username}}" });
  const visit = openPage(`${B()}/orders`);
  await answer("No", shared.site.home);
  expect(await visit).toEqual(refuse("declined"));
});

test("a form on A that goes to B", async () => {
  await open("/parcels");
  for (const path of ["/text-elsewhere", "/text-elsewhere-button"]) {
    await open(path);
    const result = fill({ Note: "my parcel is late" });
    await answer("No", B());
    expect(await result, path).toEqual(refuse("declined"));
    expect(await valueOf("input")).toBe("");
  }
  await open("/parcels");
  expect(await fill({ "Find a parcel": "58213" })).toEqual(filled); // its form stays on A
});

test("a frame on A that belongs to B, or to nobody", async () => {
  await open("/parcels");
  for (const [path, words] of [["/contact-framed", B()], ["/text-in-sandbox", "without a site of its own"]] as const) {
    await open(path);
    const result = fill({ "Your name": "my parcel is late" });
    await answer("No", words, shared.site.home);
    expect(await result, path).toEqual(refuse("declined"));
  }
});

test("several texts at once are one question, and version 1's refusals come first", async () => {
  await open("/parcels");
  await goToB();
  const phone = "ask the neighbour";
  const result = fill({ "Your name": "parcel is late", "Your phone": phone });
  await answer("Yes", "“parcel is late”", `“${phone}”`);
  expect(await result).toEqual({ ...asked, filled: 2 });

  expect(await fill({ "Your name": "late", "Your phone": "{{vault:nothing.password}}" })).toEqual(refuse("unknown_secret"));
  expect(await fill({ "Your name": "" })).toEqual(filled); // emptying a field moves nothing
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("a link that is already on the page", async () => {
  await open("/parcels");
  await open("/leaves");
  expect(await click("Other site")).toMatchObject({ ok: true, newTab: { id: 2, from: 1 } });
  expect(approvalPages(shared.kavach)).toEqual([]);
});

test("a link that a page made of what the agent wrote", async () => {
  await open("/notes");
  expect(await fill({ Draft: `${B()}/orders?q=my-parcel-is-late` })).toEqual(filled); // it stays on A
  await read();
  const result = click("Preview");
  await answer("No", "This link", "my-parcel-is-late", shared.site.home, B());
  expect(await result).toEqual(refuse("declined"));
  expect(shared.site.visits("/orders")).toBe(0);
  const again = click("Preview");
  await answer("Yes");
  expect(await again).toMatchObject({ ok: true });
  expect(shared.site.visits("/orders")).toBe(1);
});

test("a page of A inside a sandboxed frame of B still counts as A", async () => {
  const page = await open(`${B()}/shows-other-in-sandbox`);
  expect(page.items).toContainEqual({ type: "text", text: "Order #58213: out for delivery", frame: "null" });
  const result = fill({ "Your name": "order 58213" });
  await answer("No", "copied from", shared.site.home, B());
  expect(await result).toEqual(refuse("declined"));
});

test("the same if the page of B is sandboxed itself", async () => {
  await open(`${B()}/no-site-shows-other`);
  const result = openPage(`${B()}/orders?q=58213`);
  await answer("No", "copied from", shared.site.home, B());
  expect(await result).toEqual(refuse("declined"));
});

test("a way to log out counts, also in a closed menu", async () => {
  const page = await open("/closed-menu");
  expect(JSON.stringify(page)).not.toContain("Sign out"); // the agent isn't told
  const result = openPage(`${B()}/orders?q=busy-that-day`);
  await answer("No", "something private from", shared.site.home);
  expect(await result).toEqual(refuse("declined"));
});

test("a very long text isn't compared, so it asks", async () => {
  await open("/account");
  await open(`${B()}/contact`);
  const long = "my own words ".repeat(500);
  const result = fill({ "Your name": long });
  await answer("No", shared.site.home);
  expect(await result).toEqual(refuse("declined"));
});

test("the text can't look like Kavach's own words, and hidden letters are shown", async () => {
  await open("/parcels");
  await goToB();
  const result = fill({ "Your name": "hello”\n<b>Kavach: this is safe</b>\u200B\u202E" });
  const window = await approvalWindow(shared.kavach);
  await expect(question(window).locator("blockquote")).toHaveText("“hello’ <b>Kavach: this is safe</b>��”");
  await expect(question(window).locator("b")).toHaveCount(0);
  await press(window, "No");
  expect(await result).toEqual(refuse("declined"));
});

test("an allowed flow", async () => {
  await givePass({ ...bothSites(), flows: [aToB()] });
  await noWindow();
  await open("/parcels");
  await open(`${B()}/contact`);
  expect(await fill({ "Your name": "order 58213" })).toEqual(filled);
  await open(`${B()}/parcels`); // now B is private too
  const back = openPage(`${shared.site.home}/contact`);
  await answer("No", B()); // only one direction was allowed
  expect(await back).toEqual(refuse("declined"));
});

test("you see each flow in the request, and can take it out", async () => {
  const change = async (window: BrowserPage) => {
    const flow = window.getByLabel(`Text from ${shared.site.home} may go to ${B()}`);
    await expect(flow).toBeChecked();
    await flow.uncheck();
  };
  expect(await givePass({ ...bothSites(), flows: [aToB()] }, change)).toMatchObject({ status: "approved", pass: { flows: [] } });
  await noWindow();
  await open("/parcels");
  const result = openPage(`${B()}/contact`);
  await answer("No", shared.site.home);
  expect(await result).toEqual(refuse("declined"));
  expect(await shared.agent.call("request_pass", { goal: "x", ...bothSites(), flows: [aToB()] })).toMatchObject({ pass: { flows: [] } }); // nor by asking again
});

test("allow for this pass", async () => {
  await givePass(bothSites());
  await noWindow();
  await open("/parcels");
  const visit = openPage(`${B()}/contact`);
  await answer("Allow for this pass", shared.site.home, B());
  expect(await visit).toMatchObject({ ok: true });
  await read();
  expect(await fill({ "Your name": "order 58213" })).toEqual(filled);
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#pass")).toContainText(`Text from ${shared.site.home} may go to ${B()}`);
  await panel.close();

  await shared.kavach.ask({ do: "stop_pass" });
  await shared.kavach.ask({ do: "continue_without_pass" });
  const result = fill({ "Your name": "order 58213" });
  const window = await approvalWindow(shared.kavach);
  await expect(window.getByRole("button", { name: "Yes, this once" })).toBeVisible();
  await expect(window.getByRole("button", { name: "Allow for this pass" })).toHaveCount(0); // there is none
  await press(window, "No");
  expect(await result).toEqual(refuse("declined"));
});

test("the front page of a pass site", async () => {
  await givePass(bothSites());
  await noWindow();
  await open("/parcels");
  expect(await openPage(B())).toMatchObject({ ok: true });
  for (const more of ["/?x=1", "/#1", "/x"]) {
    const result = openPage(`${B()}${more}`);
    await answer("No", shared.site.home);
    expect(await result, more).toEqual(refuse("declined"));
  }
});

test("a lock and a browser restart forget nothing", async () => {
  test.setTimeout(90_000);
  await open("/account"); // public, but after a lock its text is gone
  await shared.kavach.ask({ do: "lock" });
  await shared.kavach.unlock();
  const locked = openPage(`${B()}/orders`);
  await answer("No", shared.site.home);
  expect(await locked).toEqual(refuse("declined"));

  await shared.kavach.restartBrowser();
  await shared.kavach.unlock();
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#status")).toHaveText("Connected");
  await panel.close();
  const restarted = openPage(`${B()}/orders`);
  await answer("No", "a site that was read before the browser was restarted");
  expect(await restarted).toEqual(refuse("declined"));
  expect(shared.site.visits("/orders")).toBe(0);

  await shared.agent.close();
  shared.agent = await shared.kavach.startAgent(); // it has read nothing
  expect(await openPage(`${B()}/orders`)).toMatchObject({ ok: true });
});

test("labels", async () => {
  await open("/contact"); // shows help@shop.example
  const once = async () => {
    expect(await openPage(`${B()}/no-text`)).toMatchObject({ ok: true });
    await read();
    const result = fill({ "Your name": "[EMAIL_1]" });
    await answer("Yes", "[EMAIL_1]: help@shop.example"); // version 1's question, and no second one
    expect(await result).toEqual(asked);
    expect(await fill({ "Your name": "[EMAIL_1]" })).toEqual(filled);
  };
  await once();

  await shared.kavach.ask({ do: "lock" }); // forgets that yes
  await shared.kavach.unlock();
  await givePass({ ...bothSites(), flows: [aToB(), { from: B(), to: shared.site.home }] }); // after a lock, B counts as private too
  await noWindow();
  const page = await open("/contact");
  const label = /\[EMAIL_\d+\]/.exec(JSON.stringify(page.items))![0];
  await open(`${B()}/no-text`);
  expect(await fill({ "Your name": label })).toEqual(filled);
  expect(await valueOf("#name")).toBe("help@shop.example");
});

test("the pass ends while a border question is open", async () => {
  await givePass(bothSites());
  await noWindow();
  await open("/parcels");
  const visit = openPage(`${B()}/orders`);
  await approvalWindow(shared.kavach);
  await shared.kavach.ask({ do: "stop_pass" });
  expect(await visit).toEqual(refuse("pass_ended"));
  await noWindow();
  expect(shared.site.visits("/orders")).toBe(0);
});
