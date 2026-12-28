// Asks you a question and waits for your answer: in the side panel, or in a small window if that is closed.
// Questions are only in memory. If Chrome stops the worker, the question is gone and nothing happens.
import type { PassTerms } from "../../shared/messages.ts";
import type { Crossing } from "./border-rules.ts";
import type { AskReason } from "./click-rules.ts";
import type { Extra, Spot } from "./pass-rules.ts";
import { checkTerms } from "./pass-terms.ts";

export type Question =
  | {
      kind: "click";
      by: "click" | "press_enter";
      site: string;
      inSandbox: boolean; // in a frame that belongs to no site
      sendsTo: string | null; // another site that its form goes to
      label: string;
      why: AskReason;
    }
  | { kind: "details"; site: string; values: { label: string; value: string }[] }
  | {
      kind: "border";
      isLink: boolean; // a link on the page that has the agent's words in it, or may have
      texts: string[]; // what the agent wrote, made safe to show
      to: string[];
      crossing: Crossing;
      canAllow: boolean; // whether you can allow it for the rest of the pass
    }
  | { kind: "pass"; goal: string; wanted: PassTerms; values: Values }
  | { kind: "widen"; add: Extra; values: Values; mayType: string[] }; // what could be typed on a site it adds
/** Your details written out, by label, so that you know which one is meant. */
export type Values = Record<string, string>;
export type OpenQuestion = { id: string; question: Question };
export type Answer = "yes" | "yes_for_pass" | "no" | "no_answer" | "cancelled";

const PANEL = "panel/panel.html";
const WINDOW = "approval/approval.html";
const PANEL_CHECK_MS = 500;

// The agent's requests run one at a time, and wait while you look at one for a pass. So there is never more than one question.
let open: (OpenQuestion & { finish: (answer: Answer | PassTerms | Spot[]) => void }) | null = null;

/** For a question that one request waits for. */
export async function askUser(question: Exclude<Question, { kind: "pass" | "widen" }>, signal: AbortSignal): Promise<Answer> {
  return (await ask(question, signal, KAVACH_APPROVAL_MS)) as Answer;
}

/** A yes gives the terms as you have edited them. */
export async function askForPass(question: Extract<Question, { kind: "pass" }>, signal: AbortSignal): Promise<Exclude<Answer, "yes"> | PassTerms> {
  return (await ask(question, signal, KAVACH_PASS_ASK_MS)) as Exclude<Answer, "yes"> | PassTerms;
}

/** A yes gives the details that you left ticked for each site it adds. */
export async function askToWiden(question: Extract<Question, { kind: "widen" }>, signal: AbortSignal): Promise<Exclude<Answer, "yes"> | Spot[]> {
  return (await ask(question, signal, KAVACH_APPROVAL_MS)) as Exclude<Answer, "yes"> | Spot[];
}

async function ask(question: Question, signal: AbortSignal, ms: number): Promise<Answer | PassTerms | Spot[]> {
  if (signal.aborted) return "cancelled";
  const { promise, resolve } = Promise.withResolvers<Answer | PassTerms | Spot[]>();
  const done = new AbortController();
  const mine = { id: crypto.randomUUID(), question, finish: resolve };
  open = mine;
  signal.addEventListener("abort", () => resolve("cancelled"), { signal: done.signal });
  const tooLate = setTimeout(resolve, ms, "no_answer");
  void showWindow(done.signal, () => resolve("no")).catch(() => {}); // without a window, no answer is a no
  try {
    return await promise;
  } finally {
    if (open === mine) open = null;
    clearTimeout(tooLate);
    done.abort();
  }
}

export function openQuestion(): OpenQuestion | undefined {
  return open ? { id: open.id, question: open.question } : undefined;
}

type AnswerGiven = { id: string; yes: boolean; terms?: PassTerms; spots?: Spot[]; forPass?: boolean };

/** Gives a problem to show if a pass can't be like that. Does nothing if that question is no longer open. */
export function answerQuestion({ id, yes, terms, spots = [], forPass }: AnswerGiven): string | null {
  if (open?.id !== id) return null;
  if (yes && open.question.kind === "pass") {
    const checked = checkTerms(terms, open.question.wanted);
    if (typeof checked === "string") return checked;
    open.finish(checked);
  } else if (yes && open.question.kind === "widen") {
    open.finish(spots); // none, if it doesn't say
  } else if (yes && open.question.kind === "border" && open.question.canAllow && forPass) {
    open.finish("yes_for_pass");
  } else {
    open.finish(yes ? "yes" : "no");
  }
  return null;
}

/** Takes the question back, for example because the vault is locked. */
export function dropQuestion(): void {
  open?.finish("cancelled");
}

/** Opens the window as soon as there is no panel, and closes it when the question is done. */
async function showWindow(done: AbortSignal, onClosedByUser: () => void): Promise<void> {
  while (!done.aborted && (await isPanelOpen())) await new Promise((resolve) => setTimeout(resolve, PANEL_CHECK_MS));
  if (done.aborted) return;
  const created = await chrome.windows.create({ url: WINDOW, type: "popup", width: 420, height: open?.question.kind === "pass" ? 720 : 420 });
  const onRemoved = (id: number) => {
    if (id === created?.id) onClosedByUser();
  };
  chrome.windows.onRemoved.addListener(onRemoved);
  if (!done.aborted) await new Promise((resolve) => done.addEventListener("abort", resolve, { once: true }));
  chrome.windows.onRemoved.removeListener(onRemoved);
  if (created?.id !== undefined) await chrome.windows.remove(created.id);
}

async function isPanelOpen(): Promise<boolean> {
  return (await chrome.runtime.getContexts({ documentUrls: [chrome.runtime.getURL(PANEL)] })).length > 0;
}
