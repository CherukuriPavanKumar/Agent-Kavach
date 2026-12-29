// The receipt: what happened during a pass. It is made only from Kavach's own log of the pass, never from what the agent says.
// It has names of logins and labels of details, and never a value.
import type { Flow } from "../../shared/messages.ts";
import type { RefusalCode } from "../../shared/refusals.ts";
import type { LoginPart } from "./fill-rules.ts";
import type { LogEntry } from "./pass-log.ts";
import type { EndedPass } from "./pass.ts";
import { asClaim, quoted } from "./pass-terms.ts";
import type { Asked } from "./turn.ts";

type Answered = Asked & {
  site: string | null; // null for the pass itself, and at the border, which has "from" and "to"
  button: string | undefined;
  times: number;
};
type Refused = { tool: string; site: string | null; code: RefusalCode; times: number };

export type Receipt = {
  goal: string; // the agent's own words
  started: number;
  ended: number;
  endedBy: EndedPass["endedBy"];
  sites: string[]; // every site that was opened, or shown in a frame of a page that the agent read
  added: string[]; // the sites you added to the pass later
  logins: { login: string; part: LoginPart; site: string }[];
  details: { label: string; site: string }[];
  masked: Record<string, number>;
  unasked: { kind: "form" | "message"; button: string; site: string | null; time: number; isSure: boolean }[];
  answers: Answered[];
  flows: Flow[];
  blocked: Refused[]; // by you, or by a rule that protects you
  unfinished: { tool: string; site: string | null; button: string }[]; // the pass ended while this was under way
  failed: Refused[]; // for another reason, such as a page that has changed
};

/** Why something was blocked, in words. A code that isn't here means that it didn't work for another reason. */
export const blockedWords: Partial<Record<RefusalCode, string>> = {
  declined: "you said no",
  no_answer: "you didn't answer",
  wrong_site: "a login on a site it isn't for",
  wrong_field: "a login in the wrong kind of field",
  other_site_frame: "a login or detail in a frame from another site",
  new_site: "a detail on a new site",
  bad_value: "a label or login inside other text",
  unknown_secret: "a login or label that doesn't exist",
  not_kept: "something that you typed yourself, which Kavach doesn't keep",
  unknown_label: "a label that Kavach doesn't know",
  bad_address: "a kind of address that Kavach doesn't open",
  bad_pass: "a pass that can't be like that",
  user_turn: "it was your turn",
  turn_refused: "asking you again to take over",
  pass_waiting: "you were still looking at a request",
  pass_ended: "the pass had ended, or ended while a page was opening",
};

/** "goal" is the pass's goal, masked. "show" masks the name of a site. */
export function buildReceipt(pass: EndedPass, whole: LogEntry[], goal: string, show: (site: string) => string = (site) => site): Receipt {
  const log = whole.map((entry) => withSites(entry, show));
  const typed = log.flatMap((entry) => entry.typed ?? []);
  const refused = log.flatMap(({ tool, site, outcome }) => (outcome === "ok" || outcome === "stopped_midway" ? [] : [{ tool, site, code: outcome }]));
  const masked: Record<string, number> = {};
  for (const entry of log) for (const [label, times] of Object.entries(entry.masked)) masked[label] = (masked[label] ?? 0) + times;
  return {
    goal, started: pass.started, ended: pass.ended, endedBy: pass.endedBy,
    sites: unique(log.flatMap(sitesOpened)),
    added: pass.sites.filter((site) => !pass.startSites.includes(site)).map(show),
    logins: unique(typed.flatMap((one) => ("login" in one ? [one] : []))),
    details: unique(typed.flatMap((one) => ("label" in one ? [one] : []))),
    masked,
    unasked: log.flatMap(({ unasked, button = "", site, time, outcome }) => {
      return unasked ? [{ kind: unasked, button, site, time, isSure: outcome !== "invalid_form" }] : [];
    }),
    answers: counted(log.flatMap(({ asked = [], site, button }) => {
      return asked.map((one) => ({ ...one, site: one.kind === "pass" || one.to ? null : site, button: one.kind === "click" ? button : undefined }));
    })),
    flows: pass.flows.map(({ from, to }) => ({ from: show(from), to: show(to) })),
    blocked: counted(refused.filter(({ code }) => code in blockedWords)),
    unfinished: log.flatMap(({ tool, site, button = "", outcome }) => (outcome === "stopped_midway" ? [{ tool, site, button }] : [])),
    failed: counted(refused.filter(({ code }) => !(code in blockedWords))),
  };
}

/** Every site that a receipt would name, for masking them first. */
export function sitesIn(pass: EndedPass, log: LogEntry[]): string[] {
  const sites = new Set<string>();
  buildReceipt(pass, log, "", (site) => (sites.add(site), site));
  return [...sites];
}

/** The entry with every site in it as the receipt shows it. */
function withSites(entry: LogEntry, show: (site: string) => string): LogEntry {
  return {
    ...entry,
    site: entry.site && show(entry.site),
    reached: entry.reached?.map(show),
    frames: entry.frames?.map(show),
    typed: entry.typed?.map((one) => ({ ...one, site: show(one.site) })),
    asked: entry.asked?.map((one) => (one.to ? { ...one, from: one.from?.map(show), to: one.to.map(show) } : one)),
  };
}

function sitesOpened({ tool, site, outcome, reached = [], frames = [] }: LogEntry): string[] {
  const isThere = outcome === "ok" && site !== null && tool !== "request_pass" && tool !== "open_page"; // "reached" has what that opened, in order
  return [...(isThere ? [site] : []), ...reached, ...frames];
}

function unique<T>(all: T[]): T[] {
  return [...new Map(all.map((one) => [JSON.stringify(one), one])).values()];
}

function counted<T extends object>(all: T[]): (T & { times: number })[] {
  const counts = new Map<string, T & { times: number }>();
  for (const one of all) {
    const same = JSON.stringify(one);
    const known = counts.get(same);
    if (known) known.times++;
    else counts.set(same, { ...one, times: 1 });
  }
  return [...counts.values()];
}

// ---- In words, for the panel and for the copy you can save ----

export const endWords: Record<Receipt["endedBy"], string> = {
  time: "Its time was up",
  you: "You pressed “Stop now”",
  new_session: "A new agent session started",
  full: "Kavach couldn't keep any more of its record",
};
const headings: Record<Receipt["endedBy"], string> = {
  time: "Time was up", you: "You stopped the pass", new_session: "A new agent session started", full: "Kavach's record was full",
};
const answerWords: Record<Asked["answer"], string> = {
  yes: "you said yes", yes_for_pass: "you allowed it for the pass", no: "you said no", no_answer: "you didn't answer",
};
/** Your answer in words, also for the record. */
export function answerText({ kind, answer }: Pick<Asked, "kind" | "answer">): string {
  return kind === "click" && answer === "yes_for_pass" ? "you said yes, and not to ask again about ordinary forms in this pass" : answerWords[answer];
}

const askedWords: Record<Asked["kind"], string> = {
  pass: "The pass itself", widen: "Adding something to the pass, for", click: "", details: "Typing your details on",
  border: "", turn: "Taking over yourself on",
};
const partWords: Record<LoginPart, string> = { username: "username", password: "password", code: "one-time code" };

export const CANT_KNOW_TITLE = "What Kavach can't know";
const CANT_KNOW = [
  "Anything the agent did outside Kavach, such as in a terminal or with another tool.",
  "Whether the agent's goal was true, and what it does with what it has read.",
  "What a website or its scripts did by themselves, also after a form was sent.",
  "Personal data that it didn't recognise, and so didn't hide.",
  "Files that a click may have saved.",
];

/** "result" stands apart from "what" in the panel. In the copy, "between" stands between them, or else a colon. */
export type ReceiptLine = { what: string; result?: string; between?: " " };
export type ReceiptPart = { title: string; lines: ReceiptLine[] };

/** The first thing the receipt says. It is why the pass ended, because Kavach can't know whether the task is done. */
export function receiptHeading({ endedBy, unfinished }: Receipt): string {
  return unfinished.length > 0 ? "Stopped partway" : headings[endedBy];
}

export function receiptParts(receipt: Receipt): ReceiptPart[] {
  const { sites, added, logins, details, masked, unasked, answers, flows, blocked, unfinished, failed } = receipt;
  const loginNames = unique(logins.map(({ login, site }) => ({ login, site })));
  const partsOf = (one: { login: string; site: string }) => logins.filter(({ login, site }) => login === one.login && site === one.site);
  return [
    { title: "Forms and messages sent without asking you", lines: unasked.map((one) => ({ what: unaskedLine(one) })) },
    { title: "What you were asked", lines: answers.map(answerLine) },
    { title: "Blocked", lines: blocked.map((one) => ({ what: one.tool, result: `${blockedWords[one.code]}${place(one.site, ", on")}${often(one.times)}` })) },
    {
      title: "Stopped partway, so it may have happened",
      lines: unfinished.map(({ tool, site, button }) => ({ what: button ? `${tool}: ${quote(button)}${place(site, " on")}` : `${tool}${place(site, " on")}` })),
    },
    { title: "Sites opened", lines: sites.map((site) => ({ what: `${site}${added.includes(site) ? " (added during the pass)" : ""}` })) },
    { title: "Logins used", lines: loginNames.map((one) => ({ what: one.login, result: `${partsOf(one).map(({ part }) => partWords[part]).join(", ")} on ${one.site}` })) },
    { title: "Your details used", lines: details.map(({ label, site }) => ({ what: `[${label}]`, between: " ", result: `on ${site}` })) },
    { title: "Text you allowed between sites", lines: flows.map(({ from, to }) => ({ what: `Text from ${from} may go to ${to}` })) },
    { title: "Hidden from the agent", lines: Object.entries(masked).map(([label, times]) => ({ what: label, result: times === 1 ? "once" : `${times} times` })) },
    { title: "Didn't work", lines: failed.map(({ tool, site, code, times }) => ({ what: `${tool}${place(site, " on")}`, result: `${code}${often(times)}` })) },
    { title: CANT_KNOW_TITLE, lines: CANT_KNOW.map((what) => ({ what })) },
  ];
}

/** When it ended, and why. */
export function endLine({ started, ended, endedBy }: Receipt): string {
  return `${new Date(started).toLocaleString()} to ${new Date(ended).toLocaleTimeString()}. ${endWords[endedBy]}.`;
}

/** The copy you can save. */
export function receiptText(receipt: Receipt): string {
  const parts = receiptParts(receipt).map(({ title, lines }) => [title, ...(lines.length > 0 ? lines.map(lineText) : ["None"]).map((line) => `- ${line}`)].join("\n"));
  return [`Kavach receipt\n${endLine(receipt)}\nThe agent said it was for: ${quoted(receipt.goal)}`, ...parts].join("\n\n") + "\n";
}

function lineText({ what, result, between }: ReceiptLine): string {
  return result === undefined ? what : `${what}${between ?? ": "}${result}`;
}

function unaskedLine({ kind, button, site, time, isSure }: Receipt["unasked"][number]): string {
  const sent = `${new Date(time).toLocaleTimeString()}, a ${kind}: ${quote(button)}${place(site, " on")}`;
  return isSure ? sent : `${sent}. The browser stopped this form, but the page's script may have sent it.`;
}

function answerLine({ kind, answer, from = [], to = [], site, button, times }: Answered): ReceiptLine {
  const what = kind === "click" ? `${quote(button ?? "")}${place(site, " on")}`
    : kind === "border" ? `Text to${place(to.join(", "), "")} that may have come from${place(from.join(", "), "")}`
    : `${askedWords[kind]}${place(site, "")}`;
  return { what, result: `${answerText({ kind, answer })}${often(times)}` };
}

/** The words come from a website, so they mustn't be able to end the quote or start a line of their own. */
function quote(words: string): string {
  return quoted(asClaim(words));
}

function place(site: string | null, before: string): string {
  return site === null ? "" : `${before} ${site === "null" ? "a frame without a site of its own" : site}`;
}

function often(times: number): string {
  return times > 1 ? ` (${times} times)` : "";
}
