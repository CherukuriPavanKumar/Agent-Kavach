// The list of what setup added, so that undo removes exactly that. It is in Kavach's own folder.
import path from "node:path";
import type { ClaudeEntry } from "./claude.ts";
import { readJson, writeJson } from "./edit-file.ts";
import { NOTHING_ADDED, type Added } from "./settings.ts";

export type SetupRecord = {
  version: 1;
  files: string[]; // in Kavach's folder
  claudeSettings: string; // the file that "settings" is about
  settings: Added;
  claude: { added: ClaudeEntry; replaced: unknown } | null; // the entry that was there before, or null
};

const fileOf = (kavach: string) => path.join(kavach, "setup.json");

export function emptyRecord(claudeSettings: string): SetupRecord {
  return { version: 1, files: [], claudeSettings, settings: NOTHING_ADDED, claude: null };
}

/** Gives null if setup has never run here. */
export async function readRecord(kavach: string): Promise<SetupRecord | null> {
  const record = (await readJson(fileOf(kavach))) as SetupRecord | null;
  if (record === null) return null;
  // Undo deletes these files, so a changed list mustn't lead it out of the folder.
  const isInside = (file: unknown) => typeof file === "string" && /^[\w.-]+(\/[\w.-]+)*$/.test(file) && !file.split("/").includes("..");
  if (record.version !== 1 || !Array.isArray(record.files) || !record.files.every(isInside)) {
    throw new Error(`${fileOf(kavach)} was made by another version, or changed. Nothing was done.`);
  }
  return record;
}

export async function writeRecord(kavach: string, record: SetupRecord): Promise<void> {
  await writeJson(fileOf(kavach), record);
}
