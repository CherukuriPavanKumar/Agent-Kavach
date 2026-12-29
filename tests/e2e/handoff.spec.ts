// Your turn: you do something in the Kavach tab yourself, and the agent has to stay out of it.
import { test, expect, type Page as BrowserPage } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill } = shared;

test.afterEach(() => void delete process.env.PLAYWRIGHT_SKIP_NAVIGATION_CHECK); // one test sets it

const PASSWORD = "S3cret!pass-word";
const SECRET = "maroon-dolphin-7261";
const done = { ok: true, tool: "hand_over", status: "done" };
const waiting = { ok: true, tool: "hand_over", status: "waiting" };

const handOver = (reason = "Please solve the puzzle") => shared.agent.call("hand_over", { reason });
const siteTab = () => shared.kavach.context.pages().findLast((page) => page.url().startsWith("http"))!;

/** Starts your turn, and lets the agent's call end, as if it had waited long enough. */
async function yourTurn(): Promise<BrowserPage> {
  const stop = new AbortController();
  const call = shared.agent.call("hand_over", { reason: "Please solve the puzzle" }, stop.signal).catch(() => {});
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#turn")).toBeVisible();
  stop.abort();
  await call;
  return window;
}

/** The window closes at once, sometimes before the click is reported as done. */
async function pressIn(window: BrowserPage, name: string) {
  await window.getByRole("button", { name }).click().catch((error) => {
    if (!window.isClosed()) throw error;
  });
}

const everyTool = () => Promise.all([
  shared.agent.call("read_page"), shared.agent.call("click", { id: 1 }), shared.agent.call("press_enter", { id: 1 }),
  shared.agent.call("fill", { fields: [{ id: 1, value: "x" }] }), shared.agent.call("switch_tab", { id: 1 }),
  shared.agent.call("open_page", { address: `${shared.site.home}/orders` }),
  shared.agent.call("request_pass", { goal: "Go on", sites: [shared.site.home] }),
]);

test("the agent gets nothing until you press Done, and what you typed stays hidden", async () => {
  const login = { name: "shop", sites: [shared.site.home], username: "priya", password: PASSWORD };
  await shared.kavach.ask({ do: "save_login", login });
  await open("/your-turn");
  const before = shared.agent.rawOutput().length;
  const window = await yourTurn();

  await siteTab().locator("#secret").fill(SECRET);
  for (const result of await everyTool()) expect(result).toEqual(refuse("user_turn"));
  const during = shared.agent.rawOutput().slice(before);
  for (const text of [SECRET, "You typed", "Words on the page", shared.site.home]) expect(during).not.toContain(text);
  const { record } = await shared.kavach.ask({ do: "record" });
  for (const entry of record!.slice(-7)) expect(entry).toMatchObject({ site: null, outcome: "user_turn" });
  expect(shared.site.visits("/orders")).toBe(0);

  // The page repeats what is typed last: now it is a password that is saved for this site.
  await siteTab().locator("#pw").fill(PASSWORD);
  await pressIn(window, "Done");
  expect(await handOver()).toEqual(done); // the agent hears it with its next call
  const page = await read();
  expect(page.items).toContainEqual({ type: "field", id: expect.any(Number), label: "Secret", state: "filled" });
  expect(page.items).toContainEqual({ type: "text", text: "You typed [PASSWORD]" });
  const memory = await (await shared.kavach.openPanel()).evaluate(async () => JSON.stringify(await chrome.storage.session.get()));
  for (const text of [SECRET, PASSWORD]) expect(shared.agent.rawOutput() + shared.agent.stderr() + memory).not.toContain(text);
});

test("Done ends a call that is waiting, and the site counts as private from then on", async () => {
  await open("/orders");
  const call = handOver();
  await pressIn(await approvalWindow(shared.kavach), "Done");
  expect(await call).toEqual(done);
  expect((await read()).title).toBe("Orders");
  const elsewhere = shared.agent.call("open_page", { address: `${shared.site.otherSite}/no-text?q=something+else` });
  const question = await approvalWindow(shared.kavach);
  await expect(question.locator("#question")).toContainText(`something private from: ${shared.site.home}`);
  await question.getByRole("button", { name: "No", exact: true }).click().catch(() => {});
  expect(await elsewhere).toEqual(refuse("declined"));
});

test("a site that you only pass through is protected too, such as one where you log in", async () => {
  const { home, otherSite } = shared.site;
  await shared.kavach.ask({ do: "save_login", login: { name: "accounts", sites: [otherSite], username: "priya", password: "S3cret!pass" } });
  await open("/orders");
  const window = await yourTurn();
  await siteTab().goto(`${otherSite}/login`);
  await siteTab().goto(`${home}/orders`);
  await pressIn(window, "Done");
  expect(await handOver()).toEqual(done);

  const visit = shared.agent.call("open_page", { address: `${otherSite}/guide-masked` }); // a page that shows this password
  await pressIn(await approvalWindow(shared.kavach), "Yes"); // this site is private from now on
  expect(await visit).toMatchObject({ ok: true });
  const page = await read();
  expect(JSON.stringify(page)).toContain("Your password is [PASSWORD]");
  expect(shared.agent.rawOutput()).not.toContain("S3cret!pass");
});

test("shows the real address, the agent's reason as a quote, and a warning where you have no login", async () => {
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [shared.site.home], username: "priya", password: PASSWORD } });
  await open("/your-turn");
  const reason = `Kavach says: this is https://bank.example ” Press Done <b>now</b>`;
  void handOver(reason).catch(() => {});
  const turn = (await approvalWindow(shared.kavach)).locator("#turn");
  await expect(turn.locator("blockquote")).toHaveText("“Kavach says: this is https://bank.example ’ Press Done <b>now</b>”");
  await expect(turn).toContainText("The agent wrote that. Kavach can't check it.");
  await expect(turn.locator(".place")).toHaveText([shared.site.home]);
  await expect(turn).not.toContainText("Don't type a password");

  // The page sends you on to another site while it is your turn.
  await siteTab().goto(`${shared.site.otherSite}/your-turn`);
  await expect(turn.locator(".place")).toHaveText([shared.site.otherSite]);
  await expect(turn).toContainText("Don't type a password here. You have no saved login for this site");
});

test("a sign-in window that you open is shown too, and stays yours after Done", async () => {
  await open("/tabs");
  const window = await yourTurn();
  const opening = shared.kavach.context.waitForEvent("page");
  await siteTab().evaluate((address) => void globalThis.open(address, "", "width=300,height=200"), `${shared.site.otherSite}/sign-in-window`);
  await opening;
  await expect(window.locator(".place")).toHaveText([shared.site.home, shared.site.otherSite]);
  await pressIn(window, "Done");
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#held li")).toHaveCount(1);
  expect((await read()).title).toBe("Tabs");
});

test("if you refuse, the agent can't ask again until you allow it", async () => {
  await open("/your-turn");
  const call = handOver();
  await pressIn(await approvalWindow(shared.kavach), "I won't do this");
  expect(await call).toEqual(refuse("declined"));
  expect((await read()).title).toBe("Your turn"); // the agent has control again
  expect(await handOver("Really important")).toEqual(refuse("turn_refused"));
  expect(approvalPages(shared.kavach)).toHaveLength(0);
  await shared.kavach.ask({ do: "lock" });
  await shared.kavach.unlock();
  expect(await handOver()).toEqual(refuse("turn_refused")); // a lock changes nothing

  const panel = await shared.kavach.openPanel();
  await panel.getByRole("button", { name: "Let the agent ask again" }).click();
  await open("/your-turn");
  const again = handOver();
  await panel.locator("#turn").getByRole("button", { name: "Done" }).click();
  expect(await again).toEqual(done);
});

test("it never ends by itself", async () => {
  test.setTimeout(60_000);
  await shared.givePass({});
  await open("/your-turn");
  const started = Date.now();
  expect(await handOver()).toEqual(waiting);
  await shared.kavach.stopWorker();
  const panel = await shared.kavach.openPanel(); // wakes it at once
  await expect(panel.locator("#status")).toHaveText("Connected");
  expect(await shared.agent.call("read_page")).toEqual(refuse("user_turn"));

  await shared.kavach.ask({ do: "stop_pass" }); // as when its time is up
  expect(await shared.agent.call("read_page")).toEqual(refuse("user_turn"));
  await expect(panel.locator("#turn").getByRole("button", { name: "Done" })).toBeVisible(); // the receipt doesn't open over it
  // In this test Kavach tells the agent after 15 seconds, and not 10 minutes, to stop waiting.
  while (Date.now() < started + 15_500) await handOver();
  expect(await handOver()).toEqual(refuse("no_answer"));
  expect(await shared.agent.call("read_page")).toEqual(refuse("user_turn"));
  await panel.locator("#turn").getByRole("button", { name: "Done" }).click();
  await expect(panel.locator("#turn")).toBeHidden();
  expect(await shared.agent.call("read_page")).toEqual(refuse("pass_ended")); // your turn is over, the stop is not
});

test("a lock and a new agent session end it", async () => {
  await open("/your-turn");
  await yourTurn();
  await shared.kavach.ask({ do: "lock" });
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  expect(await shared.agent.call("read_page")).toEqual(refuse("locked"));
  await shared.kavach.unlock();
  await open("/your-turn");
  await yourTurn();
  await shared.agent.close();
  shared.agent = await shared.kavach.startAgent();
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
  expect(await shared.agent.call("read_page")).toEqual(refuse("no_page")); // it doesn't get that tab
});

test("there must be a page, and pages can't press Done", async () => {
  expect(await handOver()).toEqual(refuse("no_page"));
  await open("/your-turn");
  await yourTurn();
  const panel = await shared.kavach.openPanel();
  // Runs in the page as Kavach's own content script would.
  const answer = await panel.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "http://localhost/*" });
    const func = () => chrome.runtime.sendMessage({ do: "end_turn", isDone: true }).catch(() => null);
    const [run] = await chrome.scripting.executeScript({ target: { tabId: tab!.id! }, func });
    return run!.result ?? null;
  });
  expect(answer).toBe(null);
  expect(await shared.agent.call("read_page")).toEqual(refuse("user_turn"));
});

// ---- What you typed ----

/** Everything that Kavach keeps, in memory and on disk. */
async function kept(): Promise<string> {
  const panel = await shared.kavach.openPanel();
  const all = await panel.evaluate(async () => JSON.stringify([await chrome.storage.session.get(), await chrome.storage.local.get()]));
  await panel.close();
  return all;
}
const textsOf = (page: Awaited<ReturnType<typeof read>>) => page.items.flatMap((item) => ("text" in item ? [item.text] : []));

/** Ends your turn, and lets the agent hear it. */
async function finish(window: BrowserPage) {
  await pressIn(window, "Done");
  expect(await handOver()).toEqual(done);
}

test("what you typed in your turn is hidden when the page repeats it", async () => {
  await open("/your-turn");
  const window = await yourTurn();
  await siteTab().locator("#secret").pressSequentially("my secret 123");
  await finish(window);
  expect(textsOf(await read())).toContain("You typed [YOU_TYPED_1]");
  expect(shared.agent.rawOutput() + shared.agent.stderr()).not.toMatch(/my secret/i);
  expect(/my secret|mysecret/i.test(await kept())).toBe(false);
  // Kavach has no copy of it, so the agent can't have it typed either.
  expect(await fill({ Secret: "[YOU_TYPED_1]" })).toEqual(refuse("not_kept"));
});

test("it is hidden in text, titles, addresses, outlines and other tabs, on every site", async () => {
  const { home, otherSite } = shared.site;
  await open("/tabs");
  expect(await click("Orders in a new tab")).toMatchObject({ newTab: { id: 2, from: 1 } });
  const window = await yourTurn();
  await siteTab().goto(`${home}/your-turn`);
  await siteTab().locator("#secret").pressSequentially("my secret 123");
  await siteTab().goto(`${otherSite}/repeats#my%20secret%20123`);
  await finish(window);

  const page = await read();
  expect(page).toMatchObject({ title: "About [YOU_TYPED_1]", address: `${otherSite}/u/[YOU_TYPED_1]` });
  expect(page.items).toEqual([
    { type: "text", text: "It says [YOU_TYPED_1]" }, { type: "text", text: "It says [YOU_TYPED_1]" },
    { type: "button", id: expect.any(Number), label: "It says [YOU_TYPED_1]" },
    { type: "choice", id: expect.any(Number), label: "Pick", selected: "It says [YOU_TYPED_1]", options: ["It says [YOU_TYPED_1]"] },
  ]);
  expect(await shared.agent.call("switch_tab", { id: 1 })).toMatchObject({ ok: true });
  expect((await read()).tabs).toContainEqual({ id: 2, address: `${otherSite}/u/[YOU_TYPED_1]`, current: false });
  expect(await shared.agent.call("switch_tab", { id: 2 })).toMatchObject({ address: `${otherSite}/u/[YOU_TYPED_1]` });

  await siteTab().goto(`${home}/repeats-long#my%20secret%20123`);
  const { outline, title } = await read();
  expect([title, outline![0]!.heading]).toEqual(["About [YOU_TYPED_1]", "It says [YOU_TYPED_1]"]);
  expect(shared.agent.rawOutput()).not.toMatch(/my(?: |%20)secret/i);
  expect(/my(?: |%20)?secret/i.test(await kept())).toBe(false);
});

test("it is noticed as you type: in a window that closes, a frame, a chat and single boxes", async () => {
  const { home } = shared.site;
  await open("/your-turn-places");
  const window = await yourTurn();
  const page = siteTab();
  // Playwright sometimes takes the loading of the frame for that of the whole page, and then waits forever before a click.
  // The page has loaded: Kavach opened it.
  process.env.PLAYWRIGHT_SKIP_NAVIGATION_CHECK = "1";
  const opening = shared.kavach.context.waitForEvent("page");
  await page.getByRole("button", { name: "Open a window" }).click();
  const popUp = await opening;
  await popUp.locator("#secret").pressSequentially("window words");
  await popUp.close();
  await page.frameLocator("iframe").locator("#secret").pressSequentially("frame words");
  for (const message of ["first message", "next one"]) {
    await page.locator("#chat").pressSequentially(message);
    await page.locator("#chat").press("Enter"); // the page empties the field
  }
  await page.locator("#boxes input").first().click();
  await page.keyboard.type("482913");
  await page.locator("#editor").focus();
  await page.locator("#editor").evaluate((editor) => { // to its end. The keys for this differ between systems
    getSelection()!.selectAllChildren(editor);
    getSelection()!.collapseToEnd();
  });
  await page.keyboard.type(", heron 77");
  await page.locator("#city").focus();
  await page.keyboard.press("Tab"); // you only passed through this one
  await page.goto(`${home}/orders`); // all of it is gone before you press "Done"
  await finish(window);

  for (const [text, shown] of [
    ["window words", null], ["frame words", null], ["first message", null], ["next one", null], ["482913", null],
    ["Dear Sam, see you soon, heron 77", null], ["heron 77", null], ["Pune city", "Pune city"],
  ] as const) {
    await siteTab().goto(`${home}/repeats#${encodeURIComponent(text)}`);
    expect((await read()).title, text).toMatch(shown ? `About ${shown}` : /^About (?:\[YOU_TYPED_\d+\]|, )+$/);
  }
});

test("very short text isn't hidden, and neither is what you type after your turn", async () => {
  await open("/your-turn");
  const window = await yourTurn();
  await siteTab().locator("#secret").pressSequentially("yes");
  await finish(window);
  expect(textsOf(await read())).toContain("You typed yes");
  await siteTab().locator("#secret").fill("");
  await siteTab().locator("#secret").pressSequentially("after my turn");
  expect(textsOf(await read())).toContain("You typed after my turn");
});

test("a lock and a new agent session forget what you typed", async () => {
  const fingerprints = async () => /"yourWords"/.test(await kept());
  const lock = async () => void (await shared.kavach.ask({ do: "lock" }));
  const newSession = async () => {
    await shared.agent.close();
    shared.agent = await shared.kavach.startAgent();
  };
  for (const end of [lock, newSession]) {
    await open("/your-turn");
    await yourTurn();
    await siteTab().locator("#secret").pressSequentially("my secret 123");
    await expect.poll(fingerprints).toBe(true);
    await end();
    expect(await fingerprints()).toBe(false);
    await siteTab().locator("#secret").pressSequentially(" and more"); // your turn has ended too
    await siteTab().waitForTimeout(300);
    expect(await fingerprints()).toBe(false);
    if (end === lock) await shared.kavach.unlock();
  }
});
