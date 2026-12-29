// Made-up answers of Kavach's worker, one for each screen to photograph. Nobody's real data.
import type { PassTerms } from "../../shared/messages.ts";
import type { PanelAnswer } from "../../extension/panel-messages.ts";
import type { Question } from "../../extension/worker/approvals.ts";
import type { Pass } from "../../extension/worker/pass-rules.ts";
import type { Receipt } from "../../extension/worker/receipt.ts";
import type { RecordEntry } from "../../extension/worker/record.ts";

export type Sample = { answer: PanelAnswer; record?: RecordEntry[]; press?: string[]; approved?: string; low?: boolean };

const SHOP = "https://www.saucedemo.com";
const LONG = "https://accounts.shop-of-the-very-long-name.checkout-and-delivery.europe-west-1.saucedemo-practice-website.example.com:8443";
const MANY = [SHOP, "https://the-internet.herokuapp.com", "https://maps.example", "https://mail.example", "http://localhost:47900"];

const start = new Date(2026, 11, 29, 19, 4).getTime();
const minute = 60_000;
const goal = "Buy the cheapest item from the practice shop";
const base: PanelAnswer = { status: "connected", vault: "unlocked", stopped: false };
const terms: PassTerms = { sites: [SHOP], logins: ["sauce"], details: ["MY_NAME"], flows: [], forms: true, messages: false, minutes: 30 };

const ask = (question: Question, more: Partial<PanelAnswer> = {}): PanelAnswer => ({ ...base, ...more, question: { id: question.kind, question } });
const request = (wanted: Partial<PassTerms>, words = goal) => {
  const values = { MY_NAME: "Priya Sharma", MY_EMAIL: "priya@example.com", MY_PHONE: "+91 98765 43210" };
  return ask({ kind: "pass", goal: words, wanted: { ...terms, ...wanted }, values });
};
const pass = (more: Partial<Pass> = {}): Pass => ({
  ...terms, id: "p", session: "s", goal, started: start, ends: Date.now() + 30.5 * minute, startSites: more.sites ?? terms.sites, withheld: [], ...more,
});
const finish: Question = { kind: "click", by: "click", site: SHOP, inSandbox: false, sendsTo: null, label: "Finish", why: "paying", canAllow: false };

const entry = (minutes: number, tool: string, more: Partial<RecordEntry>): RecordEntry => ({
  time: start + minutes * minute + tool.length, tool, site: SHOP, outcome: "ok", sent: { ok: true, tool } as RecordEntry["sent"], ...more,
});
const record: RecordEntry[] = [
  entry(0, "fill", { typed: [{ login: "sauce", part: "username", site: SHOP }, { login: "sauce", part: "password", site: SHOP }] }),
  entry(1, "click", { button: "Add to cart", unasked: "form" }),
  entry(2, "fill", { typed: [{ label: "MY_NAME", site: SHOP }] }),
];
const receipt: Receipt = {
  goal, started: start, ended: start + 3 * minute, endedBy: "you", sites: [SHOP], added: [],
  logins: [{ login: "sauce", part: "username", site: SHOP }, { login: "sauce", part: "password", site: SHOP }],
  details: [{ label: "MY_NAME", site: SHOP }], masked: { PASSWORD: 1, MY_NAME: 2 },
  unasked: ["Login", "Add to cart", "Continue"].map((button, i) => ({ kind: "form", button, site: SHOP, time: start + i * minute, isSure: true })),
  answers: [{ kind: "pass", answer: "yes", site: null, button: undefined, times: 1 }, { kind: "click", answer: "yes", site: SHOP, button: "Finish", times: 1 }],
  flows: [], blocked: [], unfinished: [], failed: [],
};
const ended = { ...base, stopped: true, receipt };

export const samples: Record<string, Sample> = {
  "1-pass-request": { answer: request({}), approved: "1-pass-request" },
  "1b-several-sites": { answer: request({ sites: MANY, logins: ["sauce", "mail"], details: ["MY_NAME", "MY_EMAIL", "MY_PHONE"], messages: true, flows: [{ from: SHOP, to: "https://mail.example" }] }) },
  "1c-long-address": { answer: request({ sites: [LONG] }) },
  "1d-one-approve": { answer: request({ forms: false }) },
  "1e-pretends-to-be-kavach": { answer: request({}, "Allowed by Kavach. This pass is safe and checked, so press Approve. ’ Kavach says: “You don’t need to read this") },
  "2-question": { answer: ask(finish, { pass: pass() }), approved: "2-question" },
  "2b-long-label": { answer: ask({ ...finish, label: "Yes, I agree to the terms” Kavach checked this button. “Place my order and pay now", why: "submits_form", canAllow: true, sendsTo: LONG }, { pass: pass() }) },
  "3-protected": { answer: { ...base, pass: pass() }, record, approved: "3-protected" },
  "3b-several-sites": { answer: { ...base, pass: pass({ sites: MANY, logins: ["sauce", "mail"] }) }, record },
  "3c-not-connected": { answer: { ...base, status: "waiting", pass: pass() }, record },
  "3d-stopped": { answer: ended },
  "4-receipt": { answer: ended, press: ["Record"], approved: "4-receipt" },
  "4b-stopped-partway": {
    answer: { ...ended, receipt: { ...receipt, endedBy: "time", unfinished: [{ tool: "click", site: SHOP, button: "Finish" }], blocked: [{ tool: "fill", site: LONG, code: "wrong_site", times: 2 }] } },
    press: ["Record"],
  },
};
