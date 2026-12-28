// Short facts about everything the agent asked for during a pass. The receipt will be made from them.
// It has no text from a page, except the words on buttons, and those are masked.
import { KAVACH_LABEL } from "./labels.ts";
import type { RecordEntry } from "./record.ts";
import type { Store } from "./store.ts";

export type LogEntry = Omit<RecordEntry, "sent"> & {
  passId: string;
  masked: Record<string, number>; // how often each label stood in what the agent got
};
export type PassLog = ReturnType<typeof createPassLog>;

const LOG = "passLog"; // in session storage, so a lock clears it
const LABELS = new RegExp(KAVACH_LABEL.source, "g");

export function createPassLog(session: Store) {
  async function of(passId: string): Promise<LogEntry[]> {
    const all = ((await session.get(LOG)) as LogEntry[] | undefined) ?? [];
    return all.filter((entry) => entry.passId === passId);
  }

  /** Forgets the pass before this one. */
  async function add({ sent, ...facts }: RecordEntry, passId: string): Promise<void> {
    await session.set(LOG, [...(await of(passId)), { ...facts, passId, masked: countLabels(JSON.stringify(sent)) }]);
  }

  return { of, add };
}

function countLabels(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [, label] of text.matchAll(LABELS)) counts[label!] = (counts[label!] ?? 0) + 1;
  return counts;
}
