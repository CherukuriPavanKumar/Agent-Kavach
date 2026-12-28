// Your turn: you do something in the Kavach tab yourself, and the agent has to stay out of it.
import { test, expect, type Page as BrowserPage } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, approvalWindow, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read } = shared;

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
  await question.getByRole("button", { name: "No" }).click().catch(() => {});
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
  await expect(turn).toContainText("The agent says");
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
