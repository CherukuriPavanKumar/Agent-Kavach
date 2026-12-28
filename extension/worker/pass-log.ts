// Short facts about everything the agent asked for during a pass. The receipt will be made from them.
// It has no text from a page, except the words on buttons, and those are masked.
import { KAVACH_LABEL } from "./labels.ts";
import type { RecordEntry } from "./record.ts";
import type { Store } from "./store.ts";

export type LogEntry = Omit<RecordEntry, "sent"> & {
  passId: string;
  frames?: string[]; // the other sites whose frames stood in the page that the agent got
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
    const entries = [...(await of(passId)), { ...facts, passId, ...framesIn(sent), masked: countLabels(JSON.stringify(sent)) }];
    const isSaved = await session.set(LOG, entries).then(() => true, () => false); // Chrome allows only 10 MB
    return isSaved && entries.length < MAX_ENTRIES;
  }

  return { of, add };
}

function framesIn(sent: RecordEntry["sent"]): Pick<LogEntry, "frames"> {
  if (!sent.ok || sent.tool !== "read_page") return {};
  const frames = [...sent.page.items, ...(sent.page.outline ?? [])].flatMap(({ frame }) => (frame && URL.parse(frame)?.origin === frame ? [frame] : []));
  return frames.length > 0 ? { frames: [...new Set(frames)] } : {};
}

function countLabels(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [, label] of text.matchAll(LABELS)) {
    const kind = label!.toUpperCase().replace(/_\d+$/, ""); // so that a page with thousands of codes doesn't fill the log
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}
