// The record of what the agent asked for and what it was sent, so that you can check it in the panel.
// It is only in memory, and locking the vault clears it.
import type { ToolResult } from "../../shared/messages.ts";
import type { RefusalCode } from "../../shared/refusals.ts";
import type { Store } from "./store.ts";

export const RECORD = "record"; // in session storage
/** Chrome allows 10 MB in session storage, for everything together. */
export const MAX_CHARS = 4_000_000;

/** What a tool did, before masking. */
export type Done = {
  result: ToolResult;
  site: string | null; // where it happened
  approval?: "yes" | "no" | "no_answer"; // if you were asked
  login?: string; // the name of the login that was used, never what is in it
};

export type RecordEntry = Omit<Done, "result"> & {
  time: number;
  tool: string;
  outcome: "ok" | RefusalCode;
  sent: ToolResult; // exactly what the agent got
};

export type ActivityRecord = ReturnType<typeof createRecord>;

export function createRecord(session: Store) {
  /** Oldest first. */
  async function entries(): Promise<RecordEntry[]> {
    return ((await session.get(RECORD)) as RecordEntry[] | undefined) ?? [];
  }

  async function addEntry(entry: RecordEntry): Promise<void> {
    const all = [...(await entries()), entry];
    let size = 0;
    const first = all.findLastIndex((one) => (size += JSON.stringify(one).length) > MAX_CHARS) + 1;
    await session.set(RECORD, all.slice(first)); // the newest that fit
  }

  return { addEntry, entries };
}
