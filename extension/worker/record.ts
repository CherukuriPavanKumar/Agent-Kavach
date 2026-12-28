// The record of what the agent asked for and what it was sent, so that you can check it in the panel.
// It is only in memory, and locking the vault clears it.
import type { ToolResult } from "../../shared/messages.ts";
import type { RefusalCode } from "../../shared/refusals.ts";
import type { LoginPart } from "./fill-rules.ts";
import type { Store } from "./store.ts";
import type { Asked } from "./turn.ts";

export const RECORD = "record"; // in session storage
/** Chrome allows 10 MB in session storage, for everything together. A character that takes 3 bytes counts as 3 here. */
export const MAX_CHARS = 4_000_000;

/** One value that was typed: a part of a login or what a label stands for, and the site of the field. Never the value. */
export type Typed = { login: string; part: LoginPart; site: string } | { label: string; site: string };

/** What a tool did, before masking. */
export type Done = {
  result: ToolResult;
  site: string | null; // where it happened
  login?: string; // the name of the login that was used, never what is in it
  details?: string[]; // the labels of the values that were used
  typed?: Typed[]; // the same in full, for the receipt
  reached?: string[]; // the sites that this opened
  frames?: string[]; // of a page that was read: the other sites whose frames stand in it
  button?: string; // what was clicked
  loggedIn?: string[]; // of a page that was read: the sites on it with a way to log out. Not kept.
  unasked?: "form" | "message"; // sent without a question, because the pass allows it
  did?: boolean; // it got past every check, so it may have had an effect, also if it is stopped now. Not kept.
};

export type RecordEntry = Omit<Done, "result" | "loggedIn" | "did"> & {
  time: number;
  tool: string;
  asked?: Asked[]; // what you were asked, and what you answered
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
    const first = all.findLastIndex((one) => (size += new TextEncoder().encode(JSON.stringify(one)).length) > MAX_CHARS) + 1;
    await session.set(RECORD, all.slice(first)); // the newest that fit
  }

  return { addEntry, entries };
}
