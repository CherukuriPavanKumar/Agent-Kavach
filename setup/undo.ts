// The undo command: removes only what setup added, and nothing that could take the vault with it.
import { putBack, readEntry, removeEntry, sameEntry } from "./claude.ts";
import type { Computer } from "./computer.ts";
import { removeFiles } from "./copy-files.ts";
import { backUp, writeJson } from "./edit-file.ts";
import { pathIn, readSettings } from "./plan.ts";
import { readRecord, writeRecord } from "./record.ts";
import { NOTHING_ADDED, removeSettings } from "./settings.ts";
import type { Terminal } from "./terminal.ts";

/** Gives false if the user said no, or it can't be done. */
export async function undo(terminal: Terminal, computer: Computer): Promise<boolean> {
  const { places, claude, env } = computer;
  const record = await readRecord(places.kavach);
  if (!record) {
    terminal.say("Setup hasn't been run here, so there is nothing to undo.");
    return true;
  }
  if (record.claudeSettings !== places.claudeSettings) {
    terminal.say(`Setup was run with other Claude Code settings: ${record.claudeSettings}\nRun this again with the same CLAUDE_CONFIG_DIR as then.`);
    return false;
  }

  const files = record.files.filter((file) => !file.startsWith("extension/"));
  const { deny, sandbox, folders } = record.settings;
  const settings = [...deny, ...sandbox.map((name) => `sandbox.${name}`), ...folders.map((folder) => `the sandbox's rule for ${folder}`)];
  if (files.length === 0 && settings.length === 0 && !record.claude) {
    terminal.say("Nothing is left to undo.");
    terminal.say(whatStays(computer));
    return true;
  }

  terminal.say("This will be removed:\n");
  if (record.claude) terminal.say(`  Kavach in Claude Code${record.claude.replaced === null ? "" : ". The one that was there before setup comes back"}`);
  for (const setting of settings) terminal.say(`  ${setting}, from ${places.claudeSettings}`);
  for (const file of files) terminal.say(`  ${pathIn(places, file)}`);
  terminal.say(`\n${whatStays(computer)}`);
  if ((await terminal.choose("Remove these?", ["Remove them", "Keep everything"])) !== 0) {
    terminal.say("Nothing was changed.");
    return false;
  }

  const now = new Date();
  if (record.claude) {
    const { added, replaced } = record.claude;
    const entry = await readEntry(places);
    const isOurs = sameEntry(entry, added);
    const isGone = entry === null && replaced !== null; // an interrupted setup or undo removed ours, or the user's own
    if ((isOurs || isGone) && !claude) throw new Error("The \"claude\" command wasn't found, so its entry can't be changed. Nothing was changed.");
    if (isOurs || isGone) await backUp(places.claudeConfig, now);
    if (isOurs) await removeEntry({ file: claude!, env, places }, replaced);
    else if (isGone) await putBack({ file: claude!, env, places }, replaced);
    else if (entry !== null) terminal.say("Claude Code's entry for Kavach isn't setup's any more, so it stays.");
    record.claude = null;
    await writeRecord(places.kavach, record);
  }
  if (settings.length > 0) {
    const before = await readSettings(places);
    await backUp(places.claudeSettings, now);
    await writeJson(places.claudeSettings, removeSettings(before, record.settings));
    record.settings = NOTHING_ADDED;
    await writeRecord(places.kavach, record);
  }
  await removeFiles(places.kavach, files);
  record.files = record.files.filter((file) => !files.includes(file));
  await writeRecord(places.kavach, record);
  terminal.say("Removed. Your backups are still beside the files. Start Claude Code again.");
  return true;
}

function whatStays({ places }: Computer): string {
  return [
    "This stays, because your vault is in the browser:",
    `  The extension in the browser, and its folder ${pathIn(places, "extension")}`,
    `  The pairing key in ${places.keyFolder}`,
    "To remove those too: save a backup in Kavach's panel first. Then press \"Remove\" at chrome://extensions, which deletes your vault,",
    "and delete both folders.",
  ].join("\n");
}
