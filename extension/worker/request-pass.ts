// The request_pass tool. You may take longer than one call lasts, so the question stays open between calls.
// It is only in memory. If Chrome stops the worker, the question is gone and no pass begins.
import type { ToolResult } from "../../shared/messages.ts";
import { refuse, type RefusalCode } from "../../shared/refusals.ts";
import { askForPass } from "./approvals.ts";
import { asClaim, termsWanted, type PassRequest } from "./pass-terms.ts";
import type { Pass } from "./pass-rules.ts";
import { allow, valuesOf, type Asked, type Turn } from "./turn.ts";

type Outcome = "approved" | RefusalCode;
type Pending = {
  request: string;
  isOpen: boolean; // you haven't answered yet
  outcome: Promise<Outcome>;
  drop: AbortController;
};

let pending: Pending | null = null; // also after your answer, until the agent has got it

export async function requestPass(request: PassRequest, turn: Turn): Promise<ToolResult> {
  const written = JSON.stringify(request);
  if (pending?.isOpen || pending?.request === written) return waitForAnswer(pending, turn);

  const logins = (await turn.vault.logins()).map(({ name }) => name);
  const details = (await turn.vault.details()).map(({ label }) => label);
  const wanted = termsWanted(request, { logins, details });
  if (typeof wanted === "string") return refuse(wanted);

  if (await turn.pass.current()) {
    // Flows, forms, messages and time are not part of this, because you chose them for the pass as it was.
    const problem = await allow({ sites: wanted.sites, logins: wanted.logins, details: wanted.details }, turn);
    return problem ? refuse(problem) : result(turn);
  }
  const question = { kind: "pass" as const, goal: asClaim(request.goal), wanted, values: await valuesOf(wanted.details, turn.vault) };
  const drop = new AbortController();
  const mine: Pending = { request: written, isOpen: true, drop, outcome: Promise.resolve("internal") };
  mine.outcome = askAndBegin(mine, question, turn).catch(() => "internal");
  pending = mine;
  return waitForAnswer(mine, turn);
}

/** Whether you are still looking at a request. Until you have answered it, the agent can do nothing else. */
export function isPassWaiting(): boolean {
  return pending?.isOpen ?? false;
}

/** For a new agent session, which hasn't asked for this. */
export function dropPassRequest(): void {
  pending?.drop.abort();
  pending = null;
}

/** Goes on after the agent's call has ended. The pass begins when you approve, not when the agent hears of it. */
async function askAndBegin(mine: Pending, question: Parameters<typeof askForPass>[0], { vault, pass }: Turn): Promise<Outcome> {
  const signal = AbortSignal.any([mine.drop.signal, vault.untilLock()]);
  try {
    const answer = await askForPass(question, signal);
    if (typeof answer === "object") {
      await pass.begin(question.goal, answer);
      if (!signal.aborted) return "approved";
      await pass.end(); // locked, or a new agent session, at the same moment
    }
    if (answer === "no") return "declined";
    if (answer === "no_answer") return answer;
    if (pending === mine) pending = null; // it wasn't your answer, so the next call asks again
    return "cancelled";
  } finally {
    mine.isOpen = false;
  }
}

async function waitForAnswer(asked: Pending, turn: Turn): Promise<ToolResult> {
  const { promise: noAnswerYet, resolve } = Promise.withResolvers<"waiting" | "cancelled">();
  const timer = setTimeout(resolve, KAVACH_APPROVAL_MS, "waiting");
  turn.signal.addEventListener("abort", () => resolve("cancelled"), { once: true });
  if (turn.signal.aborted) resolve("cancelled");
  const outcome = await Promise.race([asked.outcome, noAnswerYet]);
  clearTimeout(timer);
  if (outcome === "waiting") return { ok: true, tool: "request_pass", status: "waiting" };

  if (outcome === "cancelled") asked.drop.abort();
  if (pending === asked) pending = null;
  const answer = answers[outcome];
  if (answer) turn.asked.push({ kind: "pass", answer });
  return outcome === "approved" ? result(turn) : refuse(outcome);
}

const answers: Partial<Record<Outcome, Asked["answer"]>> = { approved: "yes", declined: "no", no_answer: "no_answer" };

/** The terms of the pass as it is now. It may have ended before the agent heard of it. */
async function result(turn: Turn): Promise<ToolResult> {
  const pass = await turn.pass.current();
  return pass ? { ok: true, tool: "request_pass", status: "approved", pass: termsOf(pass) } : refuse("pass_ended");
}

function termsOf({ sites, logins, details, flows, forms, messages, minutes }: Pass) {
  return { sites, logins, details, flows, forms, messages, minutes };
}
