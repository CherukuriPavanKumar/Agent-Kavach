// Short facts about everything the agent asked for during a pass. The receipt will be made from them.
// It has no text from a page, except the words on buttons, and those are masked.
import { KAVACH_LABEL } from "./labels.ts";
import type { RecordEntry } from "./record.ts";
import type { Store } from "./store.ts";

export type LogEntry = Omit<RecordEntry, "sent"> & {
  passId: string;
  masked: Record<string, number>; // how often each kind of label stood in what the agent got: "EMAIL" for [EMAIL_1]
};
export type PassLog = ReturnType<typeof createPassLog>;

const LOG = "passLog"; // in session storage, so a lock clears it
/** A pass that asks for more than this ends. Together with the record, this stays under Chrome's limit in most cases. */
export const MAX_ENTRIES = 1000;
const LABELS = new RegExp(KAVACH_LABEL.source, "g");

export function createPassLog(session: Store) {
  async function of(passId: string): Promise<LogEntry[]> {
    const all = ((await session.get(LOG)) as LogEntry[] | undefined) ?? [];
    return all.filter((entry) => entry.passId === passId);
  }

  /** Forgets the pass before this one. Gives false if nothing more can be logged: then the pass must end. */
  async function add({ sent, ...facts }: RecordEntry, passId: string): Promise<boolean> {
    const entries = [...(await of(passId)), { ...facts, passId, masked: countLabels(fromPage(sent)) }];
    const isSaved = await session.set(LOG, entries).then(() => true, () => false); // Chrome allows only 10 MB
    return isSaved && entries.length < MAX_ENTRIES;
  }

  return { of, add };
}

/** What the agent got, without Kavach's own words: a refusal can name a label only to explain it. */
function fromPage(sent: RecordEntry["sent"]): string {
  return sent.ok ? JSON.stringify(sent) : (sent.stillOn ?? "");
}

function countLabels(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [, label] of text.matchAll(LABELS)) {
    const kind = label!.toUpperCase().replace(/_\d+$/, ""); // so that a page with thousands of codes doesn't fill the log
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}
