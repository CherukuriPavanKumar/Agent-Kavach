// Asks you a question and waits for your answer: in the side panel, or in a small window if that is closed.
// Questions are only in memory. If Chrome stops the worker, the question is gone and nothing happens.
import type { AskReason } from "./click-rules.ts";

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
  | { kind: "details"; site: string; values: { label: string; value: string }[] };
export type OpenQuestion = { id: string; question: Question };
export type Answer = "yes" | "no" | "no_answer" | "cancelled";

const PANEL = "panel/panel.html";
const WINDOW = "approval/approval.html";
const PANEL_CHECK_MS = 500;

// The agent's requests run one at a time, so there is never more than one question.
let open: (OpenQuestion & { finish: (answer: Answer) => void }) | null = null;

export async function askUser(question: Question, signal: AbortSignal): Promise<Answer> {
  if (signal.aborted) return "cancelled";
  const { promise, resolve } = Promise.withResolvers<Answer>();
  const done = new AbortController();
  open = { id: crypto.randomUUID(), question, finish: resolve };
  signal.addEventListener("abort", () => resolve("cancelled"), { signal: done.signal });
  const tooLate = setTimeout(resolve, KAVACH_APPROVAL_MS, "no_answer");
  void showWindow(done.signal, () => resolve("no")).catch(() => {}); // without a window, no answer is a no
  try {
    return await promise;
  } finally {
    open = null;
    clearTimeout(tooLate);
    done.abort();
  }
}

export function openQuestion(): OpenQuestion | undefined {
  return open ? { id: open.id, question: open.question } : undefined;
}

/** Does nothing if that question is no longer open. */
export function answerQuestion(id: string, yes: boolean): void {
  if (open?.id === id) open.finish(yes ? "yes" : "no");
}

/** Takes the question back, for example because the vault is locked. */
export function dropQuestion(): void {
  open?.finish("cancelled");
}

/** Opens the window as soon as there is no panel, and closes it when the question is done. */
async function showWindow(done: AbortSignal, onClosedByUser: () => void): Promise<void> {
  while (!done.aborted && (await isPanelOpen())) await new Promise((resolve) => setTimeout(resolve, PANEL_CHECK_MS));
  if (done.aborted) return;
  const created = await chrome.windows.create({ url: WINDOW, type: "popup", width: 420, height: 420 });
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
