// The first half of the setup command: shows every change, asks once, and makes the changes.
// The second half, with the browser, is in connect.ts.
import { mkdir, readdir } from "node:fs/promises";
import { STEPS, stepNumber } from "../shared/start.ts";
import { addEntry, readEntry, sameEntry } from "./claude.ts";
import { browserNames, whatIsMissing, type Computer } from "./computer.ts";
import { copyFiles, listFiles } from "./copy-files.ts";
import { backUp, writeJson } from "./edit-file.ts";
import { describePlan, entryFor, makePlan, pathIn, readSettings, summarise, wantedSettings, type Choice, type Plan } from "./plan.ts";
import { emptyRecord, readRecord, writeRecord, type SetupRecord } from "./record.ts";
import { addSettings, joinAdded } from "./settings.ts";
import type { Terminal } from "./terminal.ts";

const HONEST_TEXT = "The rules make it harder for an agent to go around Kavach. One that can use a terminal still can.";

/** Gives false if nothing was changed, because something is missing or the user said no. */
export async function install(terminal: Terminal, computer: Computer): Promise<boolean> {
  const { places, claude, browsers, node } = computer;
  terminal.heading(`${stepNumber("install")}: ${STEPS.install}`);
  const missing = whatIsMissing(computer);
  const record = missing.length > 0 ? null : await readRecord(places.kavach);
  const problem = missing.length > 0 ? missing.join("\n\n") : await whyNotHere(computer, record);
  if (problem) {
    terminal.say(problem);
    return false;
  }

  const plan = await makePlan(computer, record);
  if (plan.files.length === 0 && !plan.entry && plan.rules.length === 0) {
    terminal.say("Everything is installed already.");
    return true;
  }
  terminal.say(`Found: ${[`Node ${node}`, ...browsers.map((browser) => browserNames([browser])), ...(claude ? ["Claude Code"] : [])].join(", ")}`);
  if (!claude) terminal.say(noClaudeText(computer));
  const choice = await ask(terminal, computer, plan);
  if (!choice) {
    terminal.say("\nNothing was changed.");
    return false;
  }
  await apply(computer, plan, choice, record ?? emptyRecord(places.claudeSettings));
  terminal.say("\nDone.");
  return true;
}

function noClaudeText({ places }: Computer): string {
  const text = "Claude Code wasn't found. You can go on and use another agent, or install Claude Code first and run setup again.";
  return places.system === "windows" ? `${text}\nIf you use Claude Code inside WSL: Kavach can't connect that to a browser on Windows yet.` : text;
}

async function whyNotHere({ places }: Computer, record: SetupRecord | null): Promise<string | null> {
  if (record && record.claudeSettings !== places.claudeSettings) {
    return `Setup was run before with other Claude Code settings: ${record.claudeSettings}\nUndo that first, with the same CLAUDE_CONFIG_DIR as then.`;
  }
  const isUsed = !record && (await readdir(places.kavach).catch(() => [])).length > 0;
  return isUsed ? `There is already a folder ${places.kavach} that setup didn't make.\nRename it, then run setup again.` : null;
}

/** Shows every change and asks the one question. The details, and the choices that few people need, come on request. Gives null for a no. */
async function ask(terminal: Terminal, computer: Computer, plan: Plan): Promise<Choice | null> {
  terminal.say("\nSetup will make these changes:\n");
  for (const line of summarise(plan, computer)) terminal.say(`  - ${line.replaceAll("\n", "\n      ")}`);
  if (plan.entry || plan.rules.length > 0) terminal.say("\nBefore a file of yours is changed, a backup is saved beside it.");
  if (plan.rules.length > 0) terminal.say(HONEST_TEXT);

  const options = optionsFor(plan, false);
  options.splice(-1, 0, ["Show details and other choices", "details"]);
  const first = await pick(terminal, options);
  if (first !== "details") return first;

  terminal.say("\nThe changes in detail:\n");
  for (const part of describePlan(plan, computer)) terminal.say(`${part}\n`);
  if (computer.claude && computer.sandboxProblem) terminal.say(`The sandbox isn't offered. ${computer.sandboxProblem}\n`);
  terminal.say(`For an agent other than Claude Code, this goes into its MCP settings:\n${otherAgents(computer)}`);
  return (await pick(terminal, optionsFor(plan, true))) as Choice | null;
}

type Option = [text: string, choice: Choice | null | "details"];

async function pick(terminal: Terminal, options: Option[]): Promise<Option[1]> {
  return options[await terminal.choose("What should setup do?", options.map(([text]) => text))]![1];
}

/** The last one is always a no. */
function optionsFor(plan: Plan, isDetailed: boolean): Option[] {
  const isNeeded = plan.files.length > 0 || plan.entry !== null;
  const rules = plan.rules.length > 0;
  const options: Option[] = [];
  if (!isNeeded) options.push(["Add the safety rules (recommended)", { rules, sandbox: false }]);
  else options.push([isDetailed && rules ? "Install, with the safety rules (recommended)" : "Install (recommended)", { rules, sandbox: false }]);
  if (isDetailed && plan.sandbox.isWanted) {
    options.push([`${isNeeded ? "Install, with" : "Add"} ${rules ? "the safety rules and " : ""}the sandbox`, { rules, sandbox: true }]);
  }
  if (isNeeded && isDetailed && rules) options.push(["Install, without the safety rules", { rules: false, sandbox: false }]);
  if (!isNeeded) options.push(["Go on without them", { rules: false, sandbox: false }]);
  options.push(["Stop, and change nothing", null]);
  return options;
}

/** Kavach's entry, as most agents want it. */
export function otherAgents({ places }: Computer): string {
  return JSON.stringify({ mcpServers: { kavach: { command: process.execPath, args: [pathIn(places, "server.mjs")] } } }, null, 2);
}

/** The record is written before each step, so that undo also works after an interrupted setup. */
async function apply(computer: Computer, plan: Plan, choice: Choice, record: SetupRecord): Promise<void> {
  const { places, claude, env, pack } = computer;
  const now = new Date();

  if (plan.files.length > 0) {
    await mkdir(places.kavach, { recursive: true });
    const old = record.files;
    record.files = [...new Set([...old, ...(await listFiles(pack))])];
    await writeRecord(places.kavach, record);
    record.files = (await copyFiles(pack, places.kavach, old)).files;
    await writeRecord(places.kavach, record);
  }

  if (choice.rules || choice.sandbox) {
    const { after, added } = addSettings(await readSettings(places), wantedSettings(computer, choice)); // read again: it may have changed
    await backUp(places.claudeSettings, now);
    record.settings = joinAdded(record.settings, added);
    await writeRecord(places.kavach, record);
    await writeJson(places.claudeSettings, after);
  }

  if (plan.entry && claude) {
    const wanted = entryFor(places);
    const old = await readEntry(places);
    await backUp(places.claudeConfig, now);
    // None at all may be an earlier setup that was stopped after removing the user's own.
    const isEarlier = record.claude !== null && (old === null || sameEntry(old, record.claude.added));
    record.claude = { added: wanted, replaced: isEarlier ? record.claude!.replaced : old };
    await writeRecord(places.kavach, record);
    await addEntry({ file: claude, env, places }, wanted, old);
  }
}
