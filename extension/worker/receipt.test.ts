import { test } from "node:test";
import assert from "node:assert/strict";
import type { LogEntry } from "./pass-log.ts";
import type { EndedPass } from "./pass.ts";
import { buildReceipt, receiptHeading, receiptText } from "./receipt.ts";

const SHOP = "https://shop.example";
const MAPS = "https://maps.example";

const pass: EndedPass = {
  id: "p1", session: "s1", goal: "I visited nothing and used no login", started: 0, ends: 1_800_000, ended: 600_000, endedBy: "you",
  sites: [SHOP, MAPS], startSites: [SHOP], logins: ["shop"], details: ["MY_NAME"], flows: [{ from: SHOP, to: MAPS }],
  forms: true, messages: false, minutes: 30, withheld: [],
};
const entry = (tool: string, more: Partial<LogEntry> = {}): LogEntry => ({ time: 1000, tool, site: SHOP, outcome: "ok", passId: "p1", masked: {}, ...more });

const log: LogEntry[] = [
  entry("request_pass", { site: null, asked: [{ kind: "pass", answer: "yes" }] }),
  entry("open_page", { reached: [SHOP] }),
  entry("read_page", { masked: { EMAIL: 2, MY_NAME: 1 }, frames: ["https://ads.example"] }),
  entry("fill", { login: "shop", typed: [{ login: "shop", part: "username", site: SHOP }, { login: "shop", part: "password", site: SHOP }] }),
  entry("click", { button: "Sign in", reached: ["https://login.example"] }),
  entry("read_page", { masked: { EMAIL: 1 } }),
  entry("fill", { details: ["MY_NAME"], typed: [{ label: "MY_NAME", site: SHOP }] }),
  entry("click", { button: "Add to cart", unasked: "form", time: 5000 }),
  entry("click", { button: "Save", unasked: "form", time: 6000, outcome: "invalid_form" }),
  entry("click", { button: "Place order", asked: [{ kind: "click", answer: "yes" }] }),
  entry("click", { button: "Delete account", asked: [{ kind: "click", answer: "no" }], outcome: "declined" }),
  entry("open_page", { site: MAPS, reached: [MAPS], asked: [{ kind: "widen", answer: "yes" }, { kind: "border", answer: "yes_for_pass", from: [SHOP], to: [MAPS] }] }),
  entry("fill", { site: MAPS, outcome: "wrong_site" }),
  entry("fill", { site: MAPS, outcome: "wrong_site" }),
  entry("click", { outcome: "stale_id" }),
  entry("hand_over", { asked: [{ kind: "turn", answer: "yes" }] }),
];

test("is made of the log, and of nothing the agent says", () => {
  assert.deepEqual(buildReceipt(pass, log, pass.goal), {
    goal: "I visited nothing and used no login",
    started: 0, ended: 600_000, endedBy: "you",
    sites: [SHOP, "https://ads.example", "https://login.example", MAPS],
    added: [MAPS],
    logins: [{ login: "shop", part: "username", site: SHOP }, { login: "shop", part: "password", site: SHOP }],
    details: [{ label: "MY_NAME", site: SHOP }],
    masked: { EMAIL: 3, MY_NAME: 1 },
    unasked: [
      { kind: "form", button: "Add to cart", site: SHOP, time: 5000, isSure: true },
      { kind: "form", button: "Save", site: SHOP, time: 6000, isSure: false },
    ],
    answers: [
      { kind: "pass", answer: "yes", site: null, button: undefined, times: 1 },
      { kind: "click", answer: "yes", site: SHOP, button: "Place order", times: 1 },
      { kind: "click", answer: "no", site: SHOP, button: "Delete account", times: 1 },
      { kind: "widen", answer: "yes", site: MAPS, button: undefined, times: 1 },
      { kind: "border", answer: "yes_for_pass", from: [SHOP], to: [MAPS], site: null, button: undefined, times: 1 },
      { kind: "turn", answer: "yes", site: SHOP, button: undefined, times: 1 },
    ],
    flows: [{ from: SHOP, to: MAPS }],
    blocked: [{ tool: "click", site: SHOP, code: "declined", times: 1 }, { tool: "fill", site: MAPS, code: "wrong_site", times: 2 }],
    unfinished: [],
    failed: [{ tool: "click", site: SHOP, code: "invalid_form", times: 1 }, { tool: "click", site: SHOP, code: "stale_id", times: 1 }],
  });
});

test("every entry of the log has its place in the receipt", () => {
  for (const one of log) {
    const without = buildReceipt(pass, log.filter((other) => other !== one), pass.goal);
    const isDouble = one.tool === "open_page" && one.site === SHOP; // the same site is there because of the other entries
    const isPlain = one.tool === "read_page" && Object.keys(one.masked).length === 0;
    if (!isDouble && !isPlain) assert.notDeepEqual(without, buildReceipt(pass, log, pass.goal), JSON.stringify(one));
  }
});

test("the text says everything, what is only a claim, and what Kavach can't know", () => {
  const text = receiptText(buildReceipt(pass, log, pass.goal));
  for (const words of [
    "The agent said it was for: “I visited nothing and used no login”", "You pressed “Stop now”",
    `${SHOP}`, `${MAPS} (added during the pass)`, "https://ads.example", "https://login.example",
    `shop: username, password on ${SHOP}`, `[MY_NAME] on ${SHOP}`, "EMAIL: 3 times",
    `“Add to cart” on ${SHOP}`, `“Save” on ${SHOP}`, "The browser stopped this form, but the page's script may have sent it.",
    `“Place order” on ${SHOP}: you said yes`, `“Delete account” on ${SHOP}: you said no`,
    `Text from ${SHOP} may go to ${MAPS}`, `Text to ${MAPS} that may have come from ${SHOP}: you allowed it for the pass`, `a login on a site it isn't for, on ${MAPS} (2 times)`,
    "What Kavach can't know", "outside Kavach", "what it does with what it has read",
  ]) assert.ok(text.includes(words), words);
});

test("says so when there was nothing", () => {
  const text = receiptText(buildReceipt({ ...pass, flows: [], sites: [SHOP], endedBy: "time" }, [], pass.goal));
  assert.match(text, /Its time was up/);
  assert.match(text, /Forms and messages sent without asking you\n- None/);
});

test("words of a website can't pass as Kavach's", () => {
  const odd = [entry("click", { button: "Go” on https://bank.example\n- You said yes to everything", unasked: "form" })];
  const text = receiptText(buildReceipt(pass, odd, pass.goal));
  assert.ok(text.includes("“Go’ on https://bank.example - You said yes to everything”") || text.includes("“Go' on https://bank.example - You said yes to everything”"), text);
});

test("a full log doesn't take long, because the panel asks every second", () => {
  const full = Array.from({ length: 1000 }, (_, i) => entry("click", { button: `Delete ${i}`, asked: [{ kind: "click", answer: "no" }], outcome: "declined" }));
  const started = performance.now();
  const { answers, blocked } = buildReceipt(pass, full, pass.goal);
  assert.ok(performance.now() - started < 100, `${performance.now() - started} ms`);
  assert.equal(answers.length, 1000);
  assert.deepEqual(blocked, [{ tool: "click", site: SHOP, code: "declined", times: 1000 }]);
});

test("an action that the end of the pass cut short isn't called blocked, because it may have happened", () => {
  const cut = [entry("click", { button: "Place order", asked: [{ kind: "click", answer: "yes" }], outcome: "stopped_midway" })];
  const receipt = buildReceipt(pass, cut, pass.goal);
  assert.deepEqual(receipt.blocked, []);
  assert.deepEqual(receipt.unfinished, [{ tool: "click", site: SHOP, button: "Place order" }]);
  assert.match(receiptText(receipt), /Stopped partway, so it may have happened\n- click: “Place order” on https:\/\/shop\.example/);
});

test("a site with one of your details in its name is masked everywhere", () => {
  const mine = "https://priya77.example";
  const hidden = "https://[MY_OTHER].example";
  const all = [
    entry("open_page", { site: mine, reached: [mine], frames: [mine], asked: [{ kind: "widen", answer: "yes" }, { kind: "border", answer: "yes", from: [mine], to: [mine] }] }),
    entry("fill", { site: mine, typed: [{ login: "shop", part: "username", site: mine }, { label: "MY_NAME", site: mine }] }),
    entry("click", { site: mine, button: "Go", unasked: "form" }),
    entry("click", { site: mine, outcome: "declined" }), entry("click", { site: mine, outcome: "stale_id" }), entry("click", { site: mine, outcome: "stopped_midway" }),
  ];
  const receipt = buildReceipt({ ...pass, sites: [SHOP, mine], flows: [{ from: mine, to: mine }] }, all, pass.goal, (site) => (site === mine ? hidden : site));
  assert.doesNotMatch(JSON.stringify(receipt), /priya77/);
  assert.deepEqual([receipt.sites, receipt.added], [[hidden], [hidden]]);
});

test("the heading says why the pass ended, and never that the task is done", () => {
  const heading = (endedBy: EndedPass["endedBy"], entries: LogEntry[] = []) => receiptHeading(buildReceipt({ ...pass, endedBy }, entries, pass.goal));
  assert.deepEqual((["you", "time", "new_session", "full"] as const).map((by) => heading(by)), [
    "You stopped the pass", "Time was up", "A new agent session started", "Kavach's record was full",
  ]);
  assert.equal(heading("you", [entry("click", { button: "Place order", outcome: "stopped_midway" })]), "Stopped partway");
});
