// What a tool needs while it handles one request: the vault, the pass, and a way to ask you something.
import type { RefusalCode } from "../../shared/refusals.ts";
import { askToWiden, askUser, type Answer, type Question, type Values } from "./approvals.ts";
import type { Border } from "./border.ts";
import type { Handoff } from "./handoff.ts";
import { isSameSpot, missingFrom, type Extra, type Pass, type Spot } from "./pass-rules.ts";
import type { PassKeeper } from "./pass.ts";
import type { Vault } from "./vault.ts";

export type Turn = {
  vault: Vault;
  pass: PassKeeper;
  border: Border;
  handoff: Handoff;
  signal: AbortSignal; // aborted if the request is cancelled, the vault is locked or the pass ends
  asked: Asked[]; // what you were asked for this request. If you didn't say yes, it is the last one.
};
export type Asked = {
  kind: Question["kind"] | "turn";
  answer: Exclude<Answer, "cancelled">;
  from?: string[]; // at the border: the sites the text may be from
  to?: string[]; // and those it would go to
};

/** Gives null for a yes, and otherwise why the request must stop. */
export async function ask(question: Parameters<typeof askUser>[0], turn: Turn): Promise<RefusalCode | null> {
  const answer = await askUser(question, turn.signal);
  if (question.kind !== "border") return heard(question.kind, answer, turn);
  const { to, crossing: { copiedFrom, maybeFrom } } = question;
  return heard(question.kind, answer, turn, { from: [...new Set([...copiedFrom, ...maybeFrom])], to });
}

/** Whether you said yes to something for this request, for the agent to know. The end of your turn isn't a yes to it. */
export function wasApproved({ asked }: Turn): true | undefined {
  return asked.some(({ kind }) => kind !== "turn") || undefined;
}

function heard(kind: Question["kind"], answer: Answer, turn: Turn, sites: Pick<Asked, "from" | "to"> = {}): RefusalCode | null {
  if (answer === "cancelled") return "cancelled";
  turn.asked.push({ kind, answer, ...sites });
  return answer === "yes" || answer === "yes_for_pass" ? null : answer === "no" ? "declined" : "no_answer";
}

/** If there is a pass that doesn't cover this, asks you to add it. Gives null if the request may go on. */
export async function allow(need: Extra, turn: Turn): Promise<RefusalCode | null> {
  const pass = await turn.pass.current();
  if (!pass) return turn.signal.aborted ? "cancelled" : null; // it has just ended, or there was none
  const add = missingFrom(pass, need);
  if (Object.keys(add).length === 0) return null;
  if (add.sites?.includes("null")) return "no_page"; // it isn't on any site, so it can't be added

  const { sites = [], details = [], spots = [] } = add;
  const mayType = sites.length > 0 ? [...pass.details, ...details] : [];
  const values = await valuesOf([...mayType, ...details, ...spots.map(({ label }) => label)], turn.vault);
  const answer = await askToWiden({ kind: "widen", add, mayType, values }, turn.signal);
  const problem = heard("widen", typeof answer === "string" ? answer : "yes", turn);
  if (problem || typeof answer === "string") return problem;
  const shown = sites.flatMap((site) => mayType.map((label) => ({ label, site })));
  const unticked = shown.filter((spot) => !answer.some((kept) => isSameSpot(kept, spot)));
  return addToPass(add, unticked, turn);
}

/** Call this only after your yes. Gives null if the pass has it now. */
export function addToPass(add: Extra, unticked: Spot[], turn: Turn): Promise<RefusalCode | null> {
  return widen(() => turn.pass.add(add, unticked), turn);
}

/** Call this only after you pressed "Don't ask again for ordinary forms in this pass". */
export function allowForms(turn: Turn): Promise<RefusalCode | null> {
  return widen(() => turn.pass.allowForms(), turn);
}

async function widen(change: () => Promise<Pass | null>, turn: Turn): Promise<RefusalCode | null> {
  const untilLock = turn.vault.untilLock();
  if (turn.signal.aborted) return "cancelled"; // also by a lock before this line
  const wider = await change();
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
