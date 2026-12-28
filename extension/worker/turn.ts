// What a tool needs while it handles one request: the vault, the pass, and a way to ask you something.
import type { RefusalCode } from "../../shared/refusals.ts";
import { askUser, type Answer, type Question, type Values } from "./approvals.ts";
import { missingFrom, type Extra } from "./pass-rules.ts";
import type { PassKeeper } from "./pass.ts";
import type { Vault } from "./vault.ts";

export type Turn = {
  vault: Vault;
  pass: PassKeeper;
  signal: AbortSignal; // aborted if the request is cancelled, the vault is locked or the pass ends
  asked: Asked[]; // what you were asked for this request. If you didn't say yes, it is the last one.
};
export type Asked = { kind: Question["kind"]; answer: Exclude<Answer, "cancelled"> };

/** Gives null for a yes, and otherwise why the request must stop. */
export async function ask(question: Parameters<typeof askUser>[0], turn: Turn): Promise<RefusalCode | null> {
  const answer = await askUser(question, turn.signal);
  if (answer === "cancelled") return "cancelled";
  turn.asked.push({ kind: question.kind, answer });
  return answer === "yes" ? null : answer === "no" ? "declined" : "no_answer";
}

/** If there is a pass that doesn't cover this, asks you to add it. Gives null if the request may go on. */
export async function allow(need: Extra, turn: Turn): Promise<RefusalCode | null> {
  const pass = await turn.pass.current();
  if (!pass) return turn.signal.aborted ? "cancelled" : null; // it has just ended, or there was none
  const add = missingFrom(pass, need);
  if (Object.keys(add).length === 0) return null;
  if (add.sites?.includes("null")) return "no_page"; // it isn't on any site, so it can't be added

  const untilLock = turn.vault.untilLock();
  const mayType = [...pass.details, ...(add.details ?? [])];
  const problem = await ask({ kind: "widen", add, mayType, values: await valuesOf(add.details, turn.vault) }, turn);
  if (problem) return problem;
  const wider = await turn.pass.add(add);
  if (untilLock.aborted) await turn.pass.end(); // the lock may have come just before it was saved
  return wider && !turn.signal.aborted ? null : "cancelled";
}

/** Call this right before anything happens: the request may have been stopped meanwhile. Gives null if it may go on. */
export async function whyStopped({ vault, pass, signal }: Turn): Promise<RefusalCode | null> {
  await pass.current(); // ends it if its time is up, which aborts the signal
  if ((await vault.state()) !== "unlocked") return "locked";
  return signal.aborted ? "cancelled" : null;
}

/** The details behind some labels, for you to see. */
export async function valuesOf(labels: string[] = [], vault: Vault): Promise<Values> {
  const details = (await vault.details()).filter(({ label }) => labels.includes(label));
  return Object.fromEntries(details.map(({ label, values }) => [label, values[0]!]));
}
