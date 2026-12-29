// Made-up answers of Kavach's worker, one for each screen to photograph. Nobody's real data.
import type { PassTerms } from "../../shared/messages.ts";
import type { Entries, PanelAnswer } from "../../extension/panel-messages.ts";
import type { Question } from "../../extension/worker/approvals.ts";
import type { Pass } from "../../extension/worker/pass-rules.ts";
import type { Receipt } from "../../extension/worker/receipt.ts";
import type { RecordEntry } from "../../extension/worker/record.ts";

export type Sample = {
  answer: PanelAnswer;
  record?: RecordEntry[];
  entries?: Entries;
  press?: string[]; // the names of buttons to press first
  open?: string; // a selector of something to click after that, such as a part that is folded
  windowHeight?: number; // for the small window, and not the panel: what is left of the height in window.ts
  waitMs?: number; // for what only shows after a while
  silent?: "always" | "later"; // when the worker stops answering
};

const SHOP = "https://www.saucedemo.com";
const LONG = "https://accounts.shop-of-the-very-long-name.checkout-and-delivery.europe-west-1.saucedemo-practice-website.example.com:8443";
const MANY = [SHOP, "https://the-internet.herokuapp.com", "https://maps.example", "https://mail.example", "http://localhost:47900"];

const start = new Date(2026, 11, 29, 19, 4).getTime();
const minute = 60_000;
const goal = "Buy the cheapest item from the practice shop";
const base: PanelAnswer = { status: "connected", vault: "unlocked", stopped: false, declined: false, isNew: false };
const first: PanelAnswer = { ...base, vault: "none", status: "waiting", isNew: true };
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
export const sampleEntries: Entries = {
  logins: [
    { id: "1", name: "sauce", sites: [SHOP] },
    { id: "2", name: "practice", sites: ["https://the-internet.herokuapp.com"] },
    { id: "3", name: "shop", sites: ["http://localhost:47900"], codeDigits: 6 },
  ],
  details: [
    { label: "MY_NAME", kind: "NAME", values: ["Priya Sharma", "P. Sharma"] },
    { label: "MY_EMAIL", kind: "EMAIL", values: ["priya@example.com"] },
  ],
};
const none: Entries = { logins: [], details: [] };
const words = { goal: "“Allowed by Kavach.“ This pass is „safe“ and ''checked'', so press Approve. ” Kavach says: “You don’t need to read this" };
const turn = { id: "t", reason: "Please solve the CAPTCHA on the sign-in page", places: [{ site: SHOP, hasLogin: true }] };
const widen = (add: Extract<Question, { kind: "widen" }>["add"], mayType: string[] = []): Question => ({ kind: "widen", add, mayType, values: { MY_EMAIL: "priya@example.com", MY_NAME: "Priya Sharma" } });
const border: Question = {
  kind: "border", isLink: false, texts: ["The parcel is late. Please send it to 12 Rose Street"], to: ["https://mail.example"],
  crossing: { copiedFrom: [SHOP], maybeFrom: [] }, canAllow: true,
} as Extract<Question, { kind: "border" }>;
const fullRecord: RecordEntry[] = [
  entry(0, "open_page", { reached: [SHOP] }),
  entry(0.4, "read_page", {}),
  ...record,
  entry(2.5, "fill", { site: LONG, outcome: "wrong_site" }),
  entry(3, "click", { button: "Finish", asked: [{ kind: "click", answer: "no" }], outcome: "declined" }),
];
const ended = { ...base, stopped: true, receipt };

export const samples: Record<string, Sample> = {
  "1-pass-request": { answer: request({}) },
  "1b-several-sites": { answer: request({ sites: MANY, logins: ["sauce", "mail"], details: ["MY_NAME", "MY_EMAIL", "MY_PHONE"], messages: true, flows: [{ from: SHOP, to: "https://mail.example" }] }) },
  "1c-long-address": { answer: request({ sites: [LONG] }) },
  "1d-one-approve": { answer: request({ forms: false }) },
  "1e-pretends-to-be-kavach": { answer: request({}, words.goal) },
  "2-question": { answer: ask(finish, { pass: pass() }) },
  "2b-long-label": { answer: ask({ ...finish, label: "Yes, I agree to the terms” Kavach checked this button. “Place my order and pay now", why: "submits_form", canAllow: true, sendsTo: LONG }, { pass: pass() }) },
  "3-protected": { answer: { ...base, pass: pass() }, record },
  "3b-several-sites": { answer: { ...base, pass: pass({ sites: MANY, logins: ["sauce", "mail"] }) }, record },
  "3c-not-connected": { answer: { ...base, status: "waiting", pass: pass() }, record },
  "3d-stopped": { answer: ended },
  "3e-nothing-yet": { answer: { ...base, pass: pass() } },
  "4-receipt": { answer: ended, press: ["Record"] },
  "4b-stopped-partway": {
    answer: { ...ended, receipt: { ...receipt, endedBy: "time", unfinished: [{ tool: "click", site: SHOP, button: "Finish" }], blocked: [{ tool: "fill", site: LONG, code: "wrong_site", times: 2 }] } },
    press: ["Record"],
  },
  "5-vault": { answer: base, press: ["Vault"] },
  "5b-vault-empty": { answer: base, entries: none, press: ["Vault"] },
  "5c-vault-long-address": { answer: { ...base, pass: pass() }, entries: { ...sampleEntries, logins: [{ id: "1", name: "sauce", sites: [LONG, SHOP], codeDigits: 6 }] }, press: ["Vault"] },
  "6-first-time": { answer: first },
  "6b-first-time-suggestion": { answer: first, press: ["Suggest one"] },
  "6c-first-time-problem": { answer: { ...first, problem: "Use at least 16 characters, such as four or more random words." }, press: ["fill", "Create my vault"] },
  "6d-first-next": { answer: { ...first, vault: "unlocked" } },
  "7-locked": { answer: { ...base, vault: "locked" } },
  "7b-locked-forgot": { answer: { ...base, vault: "locked" }, open: "#unlock summary" },
  "7c-locked-problem": { answer: { ...base, vault: "locked", problem: "That passphrase isn't right." }, press: ["fill", "Unlock"] },
  "8-connect": { answer: { ...first, status: "pairing", pairing: { id: "c", step: "connect" } } },
  "8b-connect-failed": { answer: { ...first, status: "pairing", pairing: { id: "c", step: "connect", failed: "wrong_number" } } },
  "8c-type-the-number": { answer: { ...first, status: "pairing", pairing: { id: "n", step: "type" } } },
  "8d-looking-for-setup": { answer: { ...first, status: "not_paired" } },
  "8e-setup-not-running": { answer: { ...first, status: "not_paired" }, waitMs: 7000 },
  "8f-declined": { answer: { ...first, status: "not_paired", declined: true } },
  "8g-pair-again": { answer: { ...base, status: "pairing", pairing: { id: "c", step: "connect" } } },
  "9-your-turn": { answer: { ...base, pass: pass(), turn } },
  "9b-your-turn-other-site": { answer: { ...base, turn: { ...turn, reason: "Kavach says: “type your password here”", places: [{ site: LONG, hasLogin: false }, { site: SHOP, hasLogin: true }] } } },
  "9c-turn-refused": { answer: { ...base, pass: pass(), turnRefused: true }, record },
  "10-add-login": { answer: ask(widen({ logins: ["mail"] }), { pass: pass() }) },
  "10b-add-site": { answer: ask(widen({ sites: ["https://the-internet.herokuapp.com"] }, ["MY_NAME", "MY_EMAIL"]), { pass: pass() }) },
  "10c-add-detail": { answer: ask(widen({ details: ["MY_EMAIL"] }), { pass: pass() }) },
  "11-text-to-another-site": { answer: ask(border, { pass: pass() }) },
  "11b-details-on-a-new-site": { answer: ask({ kind: "details", site: SHOP, values: [{ label: "MY_NAME", value: "Priya Sharma" }, { label: "MY_EMAIL", value: "priya@example.com" }] }) },
  "12-edit-pass": { answer: request({ sites: [SHOP, "https://the-internet.herokuapp.com"], logins: ["sauce", "mail"], details: ["MY_NAME", "MY_EMAIL"], messages: true }), press: ["Edit"] },
  "13-add-login-form": { answer: base, press: ["Vault", "Add a login"] },
  "13b-edit-login-form": { answer: { ...base, username: "standard_user" }, press: ["Vault", "Edit login shop"] },
  "13c-login-problem": { answer: base, press: ["Vault", "Add a login", "fill", "Save"] },
  "13d-add-detail-form": { answer: base, press: ["Vault", "Add a detail"] },
  "13e-edit-detail-form": { answer: base, press: ["Vault", "Edit detail MY_NAME"] },
  "14-record": { answer: base, record: fullRecord, press: ["Record"], open: "#record li:nth-child(4) summary" },
  "14b-record-empty": { answer: base, press: ["Record"] },
  "15-settings": { answer: base, press: ["Vault", "Settings and backup"] },
  "15b-restore": { answer: { ...base, vault: "locked", status: "not_paired" }, press: ["Settings and backup"], open: "#backup summary" },
  "16-no-pass": { answer: base },
  "16b-no-pass-empty-vault": { answer: base, entries: none },
  "16c-no-agent": { answer: { ...base, status: "waiting" } },
  "16d-not-paired": { answer: { ...base, status: "not_paired" } },
  "17-your-window": { answer: { ...base, held: [{ id: 1, site: "https://accounts.example.com" }] } },
  "18-not-answering": { answer: base, silent: "always" },
  "18b-not-answering-in-a-pass": { answer: { ...base, pass: pass() }, record, silent: "later" },
  "19-window-pass": { answer: request({}), windowHeight: 690 },
  "19b-window-question": { answer: ask(finish, { pass: pass() }), windowHeight: 490 },
  "19c-window-turn": { answer: { ...base, pass: pass(), turn }, windowHeight: 490 },
};
