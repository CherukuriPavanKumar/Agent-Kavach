// Kavach's entry in Claude Code. Claude's own command makes the changes, and here we only read the file.
import { readJson } from "./edit-file.ts";
import type { Places } from "./places.ts";
import { run } from "./programs.ts";

export type Claude = { file: string; env: NodeJS.ProcessEnv; places: Places };
export type ClaudeEntry = { type: "stdio"; command: string; args: string[] };

type Config = { mcpServers?: Record<string, unknown>; projects?: Record<string, { mcpServers?: Record<string, unknown> }> } | null;

/** The entry for all folders, or null. */
export async function readEntry(places: Places): Promise<unknown> {
  return ((await readJson(places.claudeConfig)) as Config)?.mcpServers?.kavach ?? null;
}

/** Folders that have an entry only for themselves. Claude Code uses that one there. */
export async function foldersWithTheirOwn(places: Places): Promise<string[]> {
  const projects = ((await readJson(places.claudeConfig)) as Config)?.projects ?? {};
  return Object.keys(projects).filter((folder) => projects[folder]?.mcpServers?.kavach);
}

export function sameEntry(found: unknown, wanted: ClaudeEntry): boolean {
  if (typeof found !== "object" || found === null) return false;
  const { type = "stdio", command, args = [], env = {} } = found as Partial<ClaudeEntry> & { env?: object };
  const words = (entry: { command?: string; args: string[] }) => JSON.stringify([entry.command, ...entry.args]);
  return type === "stdio" && Object.keys(env).length === 0 && words({ command, args }) === words(wanted);
}

/** Adds the entry for all folders. "old" is the one that is there now, or null. If it fails, that one is put back. */
export async function addEntry(claude: Claude, entry: ClaudeEntry, old: unknown): Promise<void> {
  if (old !== null) await mcp(claude, ["remove", "--scope", "user", "kavach"]);
  try {
    await mcp(claude, ["add", "--scope", "user", "kavach", "--", entry.command, ...entry.args]);
  } catch (error) {
    if (old !== null) await putBack(claude, old);
    throw error;
  }
}

/** Removes the entry, and puts back the one that setup replaced, if there was one. */
export async function removeEntry(claude: Claude, replaced: unknown): Promise<void> {
  await mcp(claude, ["remove", "--scope", "user", "kavach"]);
  if (replaced !== null) await putBack(claude, replaced);
}

/** Adds an entry exactly as it was. */
export async function putBack(claude: Claude, entry: unknown): Promise<void> {
  const text = JSON.stringify(entry);
  const words = ["add-json", "--scope", "user", "kavach"];
  // A .cmd file on Windows can't get quotes as words, so there the entry goes through the input.
  if (claude.file.toLowerCase().endsWith(".cmd")) await mcp(claude, [...words, "-"], text);
  else await mcp(claude, [...words, text]);
}

async function mcp({ file, env, places }: Claude, words: string[], input = ""): Promise<void> {
  const { code, output } = await run(file, ["mcp", ...words], places.system, { env, input });
  if (code !== 0) throw new Error(`"claude mcp ${words[0]}" didn't work: ${output.trim()}`);
}
