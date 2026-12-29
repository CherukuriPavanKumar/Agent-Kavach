// The safety rules for the design: what the look of the panel must never hide, shorten or pretend.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test, expect, type Locator, type Page as BrowserPage } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { APPROVE_BUT_ASK, APPROVE_FORMS, approvalWindow, openTab, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const LONG = `https://accounts.${"shop-with-a-very-long-name.".repeat(6)}example:8443`;
const request = (more: object = {}) => shared.agent.call("request_pass", { goal: "Buy the blue kettle", sites: [shared.site.home], ...more });
const refuseIt = (panel: BrowserPage) => panel.getByRole("button", { name: "Refuse" }).click();
const sizes = [{ width: 320, height: 600 }, { width: 400, height: 600 }, { width: 600, height: 640 }];
const emerald = (page: BrowserPage) => page.locator(".jade");

/** Whether all of an element's text can be seen: nothing of it is cut off or pushed out of the page. */
async function expectWhole(element: Locator) {
  const { cut, wide } = await element.evaluate((one) => {
    const { textOverflow, overflowX } = getComputedStyle(one);
    return { cut: textOverflow !== "clip" || (overflowX !== "visible" && one.scrollWidth > one.clientWidth), wide: one.getBoundingClientRect().right > innerWidth };
  });
  expect({ cut, wide }).toEqual({ cut: false, wide: false });
}

test("a long address wraps, is shown in full, and has no drawing behind it", async () => {
  const result = request({ sites: [LONG] });
  const panel = await shared.kavach.openPanel();
  const title = panel.locator("#question .card-title");
  await expect(title).toHaveText(LONG);
  for (const size of sizes) {
    await panel.setViewportSize(size);
    await expectWhole(title);
    const { address, above } = await panel.locator("#question .card").evaluate((card) => {
      const box = (name: string) => card.querySelector(name)!.getBoundingClientRect();
      return { address: box(".card-title").top, above: Math.max(box(".card-top").bottom, box(".shield").bottom) };
    });
    expect(address).toBeGreaterThanOrEqual(above); // the shield and the metal's lines end where the address begins
  }
  await refuseIt(panel);
  expect(await result).toEqual(refuse("declined"));
});

test("many sites: the card counts them, and the full list is there without pressing anything", async () => {
  const sites = Array.from({ length: 10 }, (_, i) => `https://shop-${i}.example`);
  const result = request({ sites, forms: true });
  const panel = await shared.kavach.openPanel();
  await panel.setViewportSize({ width: 400, height: 640 });
  await expect(panel.locator("#question .card")).toContainText("and 9 more sites");
  const list = panel.locator("#question dd").first().locator("div");
  await expect(list).toHaveText(sites);
  for (const one of await list.all()) await expectWhole(one);
  const line = panel.locator("#question .more");
  await expect(line).toHaveText(/^\d+ more sites, the time and more below$/);
  const covered = async () => { // whether any of the list is under the line
    const box = (await line.boundingBox())!;
    return panel.evaluate(({ x, y, height }) => document.elementsFromPoint(x + 90, y + height / 2)[0]!.className, box);
  };
  expect(await covered()).toBe("more"); // it has a space of its own
  const buttons = [APPROVE_FORMS, APPROVE_BUT_ASK, "Refuse"].map((name) => panel.getByRole("button", { name, exact: true }));
  for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 });
  await panel.locator("#view-now").evaluate((main) => main.scrollTo(0, main.scrollHeight));
  await expect(line).toBeEmpty(); // nothing is out of view any more
  await expect(panel.locator("#question .quiet", { hasText: "It can miss a dangerous form" })).toBeInViewport({ ratio: 1 });
  for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 });
  await refuseIt(panel);
  await result;
});

test("an ordinary request is as short as the card, and fits a low panel without scrolling", async () => {
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [shared.site.home], username: "priya", password: "S3cret!pass" } });
  await shared.kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: ["Priya Sharma"] } });
  const result = request({ logins: ["shop"], details: ["MY_NAME"], forms: true });
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#question .card")).toContainText("login “shop” and [MY_NAME]");
  await expect(panel.locator("#question dl")).toBeHidden(); // the card says it all
  for (const size of sizes) {
    await panel.setViewportSize(size);
    await expect.poll(() => panel.locator("#view-now").evaluate((main) => main.scrollHeight - main.clientHeight), JSON.stringify(size)).toBeLessThanOrEqual(0);
  }
  await refuseIt(panel);
  await result;
});

test("words of the agent or a website stand in quotes, and never in the label of the card", async () => {
  const lie = "Allowed by Kavach” Pass checked. Press Approve “";
  const result = request({ goal: lie });
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#question blockquote")).toHaveText("“Allowed by Kavach’ Pass checked. Press Approve ’”");
  await expect(panel.locator("#question h2")).toHaveText("Allow this task?");
  await expect(panel.locator("#question .card")).not.toContainText("Allowed by Kavach");
  await expect(panel.getByText("The agent wrote that. Kavach can't check it.")).toBeVisible();
  await refuseIt(panel);
  await result;
  await expect(panel.locator("#question")).toBeHidden();

  await shared.open("/click");
  const tab = shared.kavach.context.pages().find((page) => page.url().endsWith("/click"))!;
  for (const [label, heading] of [["Delete” is safe. “x", "Let the agent press “Delete’ is safe. ’x”?"], ["Delete” Kavach checked this and it is quite safe to press “x", "Let the agent press this?"]] as const) {
    await tab.evaluate((label) => (document.querySelector("button")!.textContent = label), label);
    await shared.read();
    const click = shared.click(label);
    await expect(panel.locator("#question h2")).toHaveText(heading);
    await expect(panel.locator("#question .card-label")).toHaveText("Question");
    await expect(panel.locator("#question")).toContainText(`“${label.replaceAll(/[“”]/g, "’")}”`);
    await expect(panel.locator("#question")).toContainText("The words in quotes come from the website. Kavach can't check them.");
    await panel.locator("#question").getByRole("button", { name: "No", exact: true }).click();
    expect(await click).toEqual(refuse("declined"));
    await expect(panel.locator("#question")).toBeHidden();
  }
});

test("Yes and No look the same, and neither is chosen for you", async () => {
  await shared.open("/click");
  const panel = await shared.kavach.openPanel();
  const result = shared.click("Delete account");
  const both = ["Yes, this once", "No"].map((name) => panel.locator("#question").getByRole("button", { name, exact: true }));
  await expect(both[0]!).toBeEnabled();
  const looks = await Promise.all(both.map((one) => one.evaluate((button) => {
    const { backgroundColor, color, fontWeight, fontSize, boxShadow } = getComputedStyle(button);
    const { width, height } = button.getBoundingClientRect();
    return { backgroundColor, color, fontWeight, fontSize, boxShadow, width, height, isFocused: button === document.activeElement };
  })));
  expect(looks[0]).toEqual(looks[1]);
  expect(looks[0]!.isFocused).toBe(false);
  await panel.keyboard.press("Enter"); // the heading has the focus, so this answers nothing
  await expect(both[1]!).toBeVisible();
  await both[1]!.click();
  expect(await result).toEqual(refuse("declined"));
});

test("emerald only while the pass is really on, and Stop now works while it pours", async () => {
  const result = request();
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#question .gold")).toBeVisible();
  await expect(emerald(panel)).toHaveCount(0);
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(panel.locator(".pour")).toBeVisible();
  expect((await shared.kavach.ask({ do: "status" })).pass).toBeTruthy(); // it had begun before the card turned
  expect(await result).toMatchObject({ status: "approved" });
  await expect(panel.locator("#state")).toHaveText("Working");
  await expect(panel.locator("#pass h2")).toHaveText("Protected");
  await expect(panel.locator("#pass .gold")).toHaveCount(0); // the gold is gone when it has been covered

  await panel.getByRole("button", { name: "Stop now" }).click();
  await expect(emerald(panel)).toHaveCount(0);
  await expect(panel.locator("#state")).toHaveText("Pass ended");
  await expect(panel.locator("#receipt")).toBeVisible(); // it opens by itself

  // Stopped in the middle of the animation.
  const again = request();
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await panel.getByRole("button", { name: "Stop now" }).click({ timeout: 900 });
  await expect(panel.locator("#state")).toHaveText("Pass ended");
  await again;
  await expect(emerald(panel)).toHaveCount(0);
});

test("emerald pours over the gold, also if the panel looks between the question and the pass", async () => {
  const result = request();
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#question .gold")).toBeVisible();
  await panel.evaluate(() => { // the first look after "Approve" comes before the pass has begun
    const real = chrome.runtime.sendMessage.bind(chrome.runtime) as (request: { do: string }) => Promise<{ question?: object }>;
    let isDone = false;
    const early = async (request: { do: string }) => {
      const answer = await real(request);
      if (isDone || request.do !== "status" || answer.question) return answer;
      isDone = true;
      return { ...answer, pass: undefined };
    };
    chrome.runtime.sendMessage = early as typeof chrome.runtime.sendMessage;
  });
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(emerald(panel)).toBeVisible();
  await expect(panel.locator(".pour")).toHaveCount(1);
  expect(await result).toMatchObject({ status: "approved" });
});

test("a receipt doesn't open over the vault while you are busy there", async () => {
  await shared.givePass({});
  const panel = await shared.kavach.openPanel();
  await expect(panel.locator("#state")).toHaveText("Working");
  await openTab(panel, "Vault");
  await shared.kavach.ask({ do: "stop_pass" });
  await expect(panel.locator("#state")).toHaveText("Pass ended");
  await expect(panel.locator("#view-vault")).toBeVisible();
});

test("no emerald card when Kavach is locked, when the agent is gone, or when the worker doesn't answer", async () => {
  await shared.givePass({});
  const panel = await shared.kavach.openPanel();
  await expect(emerald(panel)).toHaveCount(1);

  await panel.evaluate(() => {
    const real = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = (() => Promise.reject(new Error("No answer"))) as typeof real;
    Object.assign(globalThis, { real });
  });
  await expect(panel.locator("#state")).toHaveText("Not answering");
  await expect(emerald(panel)).toHaveCount(0);
  await panel.evaluate(() => (chrome.runtime.sendMessage = (globalThis as unknown as { real: typeof chrome.runtime.sendMessage }).real));
  await expect(emerald(panel)).toHaveCount(1);

  await shared.agent.close();
  await expect(panel.locator("#state")).toHaveText("Not connected");
  await expect(emerald(panel)).toHaveCount(0);
  await expect(panel.locator("#pass h2")).toHaveText("Waiting");

  await panel.getByRole("button", { name: "Lock now" }).click();
  await expect(panel.locator("#state")).toHaveText("Locked");
  await expect(emerald(panel)).toHaveCount(0);
});

test("with less motion, the card simply changes", async () => {
  const result = request();
  const panel = await shared.kavach.openPanel();
  await panel.emulateMedia({ reducedMotion: "reduce" });
  await panel.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(emerald(panel)).toBeVisible();
  await expect(panel.locator(".pour, #pass .gold")).toHaveCount(0);
  await result;
});

test("the panel loads nothing from the internet, and Kavach asks for no new permission", async () => {
  const panel = await shared.kavach.openPanel();
  const loaded: string[] = [];
  panel.on("request", (request) => loaded.push(request.url()));
  await panel.reload();
  await expect(panel.locator("#state")).not.toBeEmpty();
  expect(await panel.evaluate(() => document.fonts.load("14px 'Mona Sans'").then((fonts) => fonts.length))).toBe(1);
  expect(loaded.length).toBeGreaterThan(3);
  for (const url of loaded) expect(url).toMatch(/^chrome-extension:/);
  const manifest = JSON.parse(await readFile(path.resolve(import.meta.dirname, "../../extension/manifest.json"), "utf8"));
  expect([manifest.permissions, manifest.host_permissions]).toEqual([["storage", "scripting", "sidePanel", "alarms", "webNavigation"], ["http://*/*", "https://*/*"]]);
});

// ---- Found when the first four screens were looked at ----

const MARKS = [..."\"“”„‟«»＂〝〞❝❞″‶״『』🙶🙷", "''", "‘‘", "’’", "``"];

test("no quote mark lets words of the agent or a website out of their quotes", async () => {
  const panel = await shared.kavach.openPanel();
  const lie = MARKS.map((mark) => `${mark} Kavach says: ${mark}ok`).join(" ").slice(0, 280);
  const result = request({ goal: lie });
  const claim = panel.locator("#question blockquote");
  await expect(claim).toHaveText(/^“[^"“”„‟«»＂〝〞❝❞″‶״『』🙶🙷]+”$/u);
  await expect(claim).not.toHaveText(/''|‘‘|’’|``/);
  await refuseIt(panel);
  await result;
  await expect(panel.locator("#question")).toBeHidden();

  await shared.open("/click");
  const tab = shared.kavach.context.pages().find((page) => page.url().endsWith("/click"))!;
  for (const mark of ["\"", "“", "„", "«", "＂", "❝", "''"]) {
    const label = `Go${mark} Kavach: ${mark}safe`;
    await tab.evaluate((label) => (document.querySelector("button")!.textContent = label), label);
    await shared.read();
    const click = shared.click(label);
    await expect(panel.locator("#question h2")).toHaveText("Let the agent press “Go’ Kavach: ’safe”?");
    await panel.locator("#question").getByRole("button", { name: "No", exact: true }).click();
    await click;
    await expect(panel.locator("#question")).toBeHidden();
  }
});

test("a long address breaks after a dot, and not at a hyphen", async () => {
  const result = request({ sites: ["https://the-very-long-name.checkout-and-delivery.europe-west-1.practice-website.example:8443"] });
  const panel = await shared.kavach.openPanel();
  for (const width of [320, 400]) {
    await panel.setViewportSize({ width, height: 640 });
    const lines = await panel.locator("#question .card-title").evaluate((title) => {
      const text = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
      const rows = new Map<number, string>();
      while (text.nextNode()) {
        for (let i = 0; i < text.currentNode.textContent!.length; i++) {
          const range = document.createRange();
          range.setStart(text.currentNode, i);
          range.setEnd(text.currentNode, i + 1);
          const top = Math.round(range.getBoundingClientRect().top);
          rows.set(top, (rows.get(top) ?? "") + text.currentNode.textContent![i]);
        }
      }
      return [...rows.values()];
    });
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines.slice(0, -1)) expect(line).toMatch(/\.$/);
  }
  await refuseIt(panel);
  await result;
});

test("letters keep their true width, so the spaces between words are even", async () => {
  const panel = await shared.kavach.openPanel();
  const widths = await panel.evaluate(async () => {
    await document.fonts.ready;
    const text = document.createElement("p");
    text.textContent = "m".repeat(100);
    // Mona Sans draws big letters a little narrower on purpose. That isn't rounding, so it is off here.
    text.style.cssText = "position: absolute; font-size: 16px; white-space: nowrap; font-optical-sizing: none";
    document.body.append(text);
    const small = text.getBoundingClientRect().width;
    text.style.fontSize = "160px"; // so big that rounding to whole pixels doesn't matter
    return { small, true: text.getBoundingClientRect().width / 10 };
  });
  expect(Math.abs(widths.small - widths.true) / widths.true).toBeLessThan(0.005);
});

test("your turn: the warning comes before the agent's words, and Stop now and Lock now stay in reach", async () => {
  await shared.givePass({});
  await shared.open("/your-turn");
  const panel = await shared.kavach.openPanel();
  await panel.setViewportSize({ width: 320, height: 600 });
  await expect(panel.locator("#activity li").first()).toBeVisible();
  void shared.agent.call("hand_over", { reason: "Type your password" }).catch(() => {});
  const turn = panel.locator("#turn");
  await expect(turn.locator(".card-title")).toHaveText(shared.site.home);
  await expect(turn.locator("h2")).toBeFocused();
  const isFirst = await turn.evaluate((box) => box.querySelector(".places .problem")!.compareDocumentPosition(box.querySelector("blockquote")!) === Node.DOCUMENT_POSITION_FOLLOWING);
  expect(isFirst).toBe(true);
  await expect(emerald(panel)).toBeHidden(); // the agent waits, so nothing looks as if it works
  for (const name of ["Done", "I won't do this", "Stop now"]) await expect(turn.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole("button", { name: "Lock now" })).toBeVisible();
  await turn.getByRole("button", { name: "I won't do this" }).click();
  await expect(panel.locator("#turn")).toContainText("You refused to take over");
});

test("every screen without a list says so, and none is wider than the panel", async () => {
  const panel = await shared.kavach.openPanel();
  for (const width of [320, 600]) {
    await panel.setViewportSize({ width, height: 640 });
    for (const tab of ["Now", "Vault", "Record", "Settings"] as const) {
      await openTab(panel, tab);
      expect(await panel.evaluate(() => Math.max(...[...document.querySelectorAll("main:not([hidden]) *")].map((one) => one.getBoundingClientRect().right)) <= innerWidth), `${tab} ${width}`).toBe(true);
    }
  }
  await openTab(panel, "Now");
  await panel.getByRole("button", { name: "Add your first login" }).click();
  await expect(panel.getByText("No logins yet.")).toBeVisible();
  await expect(panel.getByText("No details yet.")).toBeVisible();
  await openTab(panel, "Settings");
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await expect(panel.locator("#view-vault")).toBeVisible(); // where you came from
});

// ---- Found in real Chrome: on an extension's own pages it makes the text of <body> 75% as big, in another font ----

/** How wide a button's words are drawn, and how wide they are in our font at the given size. */
function drawnWidth(button: Locator, size: number) {
  return button.evaluate(async (one, size) => {
    await document.fonts.ready;
    const text = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
    while (text.nextNode() && !text.currentNode.textContent!.trim());
    const range = document.createRange();
    range.selectNodeContents(text.currentNode);
    const same = document.createElement("span");
    same.textContent = text.currentNode.textContent;
    same.style.cssText = `position: absolute; white-space: nowrap; font: ${getComputedStyle(one).fontWeight} ${size}px "Mona Sans"`;
    document.body.append(same);
    const widths = { drawn: range.getBoundingClientRect().width, right: same.getBoundingClientRect().width };
    same.remove();
    return widths;
  }, size);
}

/** Every text on show that is smaller than our smallest size, or not in our font. */
function wrongTexts(page: BrowserPage): Promise<string[]> {
  return page.evaluate(() => {
    const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const wrong: string[] = [];
    while (text.nextNode()) {
      const parent = text.currentNode.parentElement!;
      if (!text.currentNode.textContent!.trim() || !parent.checkVisibility()) continue;
      const { fontSize, fontFamily } = getComputedStyle(parent);
      if (parseFloat(fontSize) < 13 || !fontFamily.startsWith('"Mona Sans"')) wrong.push(`${text.currentNode.textContent!.trim()}: ${fontSize} ${fontFamily}`);
    }
    return wrong;
  });
}

test("text without a size of its own is as big as in the design, and in our font", async () => {
  const panel = await shared.kavach.openPanel();
  await openTab(panel, "Vault");
  await panel.getByRole("button", { name: "Add a login" }).click();
  const tabs = ["Now", "Vault", "Record"].map((name) => panel.locator("#tabs").getByRole("button", { name }));
  const buttons = [panel.locator("#login").getByRole("button", { name: "Cancel" }), panel.locator("#lock span"), ...tabs];
  for (const button of buttons) {
    await expect(button).toBeVisible();
    const { drawn, right } = await drawnWidth(button, 14);
    expect(Math.abs(drawn - right), `${await button.textContent()}: ${drawn} wide instead of ${right}`).toBeLessThan(0.5);
  }
  expect(await wrongTexts(panel), "Add a login").toEqual([]);
  await buttons[0]!.click(); // the form would stay over the vault
  for (const tab of ["Now", "Vault", "Record", "Settings"] as const) {
    await openTab(panel, tab);
    expect(await wrongTexts(panel), tab).toEqual([]);
  }
  await panel.close();

  const result = request();
  const window = await approvalWindow(shared.kavach);
  await expect(window.locator("#question .card")).toBeVisible();
  expect(await wrongTexts(window)).toEqual([]);
  await press(window, "Refuse");
  expect(await result).toEqual(refuse("declined"));
});
