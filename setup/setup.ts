// The first half of the setup command: shows every change, asks once, and makes the changes.
// The second half, with the browser, is in connect.ts.
import { mkdir, readdir } from "node:fs/promises";
import { addEntry, readEntry, sameEntry } from "./claude.ts";
import { browserNames, whatIsMissing, type Computer } from "./computer.ts";
import { copyFiles, listFiles } from "./copy-files.ts";
import { backUp, writeJson } from "./edit-file.ts";
import { describePlan, entryFor, makePlan, readSettings, wantedSettings, type Choice, type Plan } from "./plan.ts";
import { emptyRecord, readRecord, writeRecord, type SetupRecord } from "./record.ts";
import { addSettings, joinAdded } from "./settings.ts";
import type { Terminal } from "./terminal.ts";

export const HONEST_TEXT = "What this can't do: an agent that can use a terminal can still go around Kavach. The rules only make that harder.";

/** Gives false if nothing was changed, because something is missing or the user said no. */
export async function install(terminal: Terminal, computer: Computer): Promise<boolean> {
  const { places, claude, browsers, node } = computer;
  const missing = whatIsMissing(computer);
  if (missing.length > 0) {
    for (const text of missing) terminal.say(text);
    return false;
  }
  terminal.say(`Node ${node}: fine`);
  terminal.say(`${browserNames(browsers)}: fine`);
  terminal.say(claude ? "Claude Code: fine" : noClaudeText(computer));

  const record = await readRecord(places.kavach);
  const problem = await whyNotHere(computer, record);
  if (problem) {
    terminal.say(`\n${problem}`);
    return false;
  }

  const plan = await makePlan(computer, record);
  const choice = await ask(terminal, computer, plan);
  if (!choice) {
    terminal.say("Nothing was changed.");
    return false;
  }
  await apply(terminal, computer, plan, choice, record ?? emptyRecord(places.claudeSettings));
  return true;
}

function noClaudeText({ places }: Computer): string {
  const text = "Claude Code: not found. You can use Kavach with another agent, or install Claude Code and run this again.";
  return places.system === "windows" ? `${text}\nIf you use Claude Code inside WSL: Kavach can't connect that to a browser on Windows yet.` : text;
}

async function whyNotHere({ places }: Computer, record: SetupRecord | null): Promise<string | null> {
  if (record && record.claudeSettings !== places.claudeSettings) {
    return `Setup was run before with other Claude Code settings: ${record.claudeSettings}\nUndo that first, with the same CLAUDE_CONFIG_DIR as then.`;
  }
  const isUsed = !record && (await readdir(places.kavach).catch(() => [])).length > 0;
  return isUsed ? `There is already a folder ${places.kavach} that setup didn't make. Rename it, then run this again.` : null;
}

/** Shows the plan and asks the one question. Gives null for a no. */
async function ask(terminal: Terminal, computer: Computer, plan: Plan): Promise<Choice | null> {
  const isNeeded = plan.files.length > 0 || plan.entry !== null;
  const hasRules = plan.rules.length > 0;
  const { isWanted: hasSandbox } = plan.sandbox;
  if (!isNeeded && !hasRules && !hasSandbox) {
    terminal.say("\nNothing needs to change: everything is in place.");
    return { rules: false, sandbox: false };
  }

  terminal.say("\nThese are all the changes:\n");
  for (const part of describePlan(plan, computer)) terminal.say(`${part}\n`);
  if (computer.claude && computer.sandboxProblem) terminal.say(`The sandbox isn't offered. ${computer.sandboxProblem}\n`);
  if (plan.entry || hasRules || hasSandbox) terminal.say("Before a file of yours is changed, a backup is saved beside it.");
  terminal.say(HONEST_TEXT);

  const options: [string, Choice | null][] = [];
  if (hasRules) options.push(["Install, with the safety rules (recommended)", { rules: true, sandbox: false }]);
  else if (isNeeded) options.push(["Install (recommended)", { rules: false, sandbox: false }]);
  if (hasSandbox) options.push([`Install, with the ${hasRules ? "safety rules and the " : ""}sandbox`, { rules: hasRules, sandbox: true }]);
  if (hasRules && isNeeded) options.push(["Install, without the safety rules", { rules: false, sandbox: false }]);
  if (isNeeded || hasRules) options.push(["Stop, and change nothing", null]);
  else options.push(["Go on without the sandbox", { rules: false, sandbox: false }]);
  return options[await terminal.choose("What should setup do?", options.map(([text]) => text))]![1];
}

/** The record is written before each step, so that undo also works after an interrupted setup. */
async function apply(terminal: Terminal, computer: Computer, plan: Plan, choice: Choice, record: SetupRecord): Promise<void> {
  const { places, claude, env, pack } = computer;
  const now = new Date();
  const backUpFile = async (file: string) => {
    const copy = await backUp(file, now);
    if (copy) terminal.say(`Backup: ${copy}`);
  };

  if (plan.files.length > 0) {
    await mkdir(places.kavach, { recursive: true });
    const old = record.files;
    record.files = [...new Set([...old, ...(await listFiles(pack))])];
    await writeRecord(places.kavach, record);
    record.files = (await copyFiles(pack, places.kavach, old)).files;
    await writeRecord(places.kavach, record);
    terminal.say(`Copied Kavach's files to ${places.kavach}`);
  }

  if (choice.rules || choice.sandbox) {
    const { after, added } = addSettings(await readSettings(places), wantedSettings(computer, choice)); // read again: it may have changed
    await backUpFile(places.claudeSettings);
    record.settings = joinAdded(record.settings, added);
    await writeRecord(places.kavach, record);
    await writeJson(places.claudeSettings, after);
    terminal.say(`Added ${choice.sandbox ? "the sandbox and the rules" : "the safety rules"} to ${places.claudeSettings}`);
  }

  if (plan.entry && claude) {
    const wanted = entryFor(places);
    const old = await readEntry(places);
    await backUpFile(places.claudeConfig);
    // None at all may be an earlier setup that was stopped after removing the user's own.
    const isEarlier = record.claude !== null && (old === null || sameEntry(old, record.claude.added));
    record.claude = { added: wanted, replaced: isEarlier ? record.claude!.replaced : old };
    await writeRecord(places.kavach, record);
    await addEntry({ file: claude, env, places }, wanted, old);
    terminal.say("Connected Kavach to Claude Code, for all your folders");
  }
}
