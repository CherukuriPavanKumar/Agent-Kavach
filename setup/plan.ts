// Works out what setup would change, and says it in words. Changes nothing.
import { readEntry, sameEntry, type ClaudeEntry } from "./claude.ts";
import type { Computer } from "./computer.ts";
import { filesToChange } from "./copy-files.ts";
import { readJson } from "./edit-file.ts";
import { ruleFor, short, type Places } from "./places.ts";
import { emptyRecord, type SetupRecord } from "./record.ts";
import { addSettings, NOTHING_ADDED, type Settings, type Wanted } from "./settings.ts";

export type Choice = { rules: boolean; sandbox: boolean };

export type Plan = {
  files: string[]; // new or different ones
  isUpdate: boolean; // setup put an earlier Kavach there
  entry: { now: unknown; wanted: ClaudeEntry } | null; // null if Claude Code isn't here, or has it already
  rules: string[]; // not there yet
  sandbox: { isWanted: boolean; inTheWay: string[] };
};

export function entryFor(places: Places): ClaudeEntry {
  return { type: "stdio", command: "node", args: [pathIn(places, "server.mjs")] };
}

export function pathIn({ kavach, system }: Places, file: string): string {
  return system === "windows" ? `${kavach}\\${file.replaceAll("/", "\\")}` : `${kavach}/${file}`;
}

/** Each rule, with what it stops. */
export function rulesFor({ places, browsers }: Computer): { rule: string; stops: string }[] {
  return [
    { rule: `Read(${ruleFor(places.keyFolder, places)})`, stops: "read Kavach's pairing key" },
    ...browsers.map(({ name, profile }) => ({ rule: `Read(${ruleFor(profile, places)})`, stops: `read ${name}'s own folder, where your vault is` })),
    { rule: `Edit(${ruleFor(places.kavach, places)})`, stops: "change Kavach itself" },
  ];
}

export function wantedSettings(computer: Computer, choice: Choice): Wanted {
  const { places, browsers } = computer;
  const hidden = [places.keyFolder, ...browsers.map(({ profile }) => profile)].map((folder) => ruleFor(folder, places).replace(/\/\*\*$/, ""));
  return { deny: choice.rules ? rulesFor(computer).map(({ rule }) => rule) : [], sandbox: choice.sandbox ? hidden : null };
}

export async function readSettings({ claudeSettings }: Places): Promise<Settings> {
  return ((await readJson(claudeSettings)) ?? {}) as Settings;
}

export async function makePlan(computer: Computer, record: SetupRecord | null): Promise<Plan> {
  const { places, claude, pack } = computer;
  const files = await filesToChange(pack, places.kavach, (record ?? emptyRecord("")).files);
  const isUpdate = (record?.files.length ?? 0) > 0;
  if (!claude) return { files, isUpdate, entry: null, rules: [], sandbox: { isWanted: false, inTheWay: [] } };

  const now = await readEntry(places);
  const wanted = entryFor(places);
  const settings = await readSettings(places);
  const rules = addSettings(settings, wantedSettings(computer, { rules: true, sandbox: false }));
  const sandbox = addSettings(settings, wantedSettings(computer, { rules: false, sandbox: true }));
  const isWanted = !computer.sandboxProblem && JSON.stringify(sandbox.added) !== JSON.stringify(NOTHING_ADDED);
  return {
    files,
    isUpdate,
    entry: sameEntry(now, wanted) ? null : { now, wanted },
    rules: rules.added.deny,
    sandbox: { isWanted, inTheWay: sandbox.inTheWay },
  };
}

const commandOf = (entry: unknown) => {
  const { command, args = [] } = entry as Partial<ClaudeEntry>;
  return [command ?? "another kind of server", ...args].join(" ");
};

/** Every change, in a line or two each. The details are in describePlan. */
export function summarise(plan: Plan, computer: Computer): string[] {
  const { places } = computer;
  const lines: string[] = [];
  if (plan.files.length > 0) lines.push(`${plan.isUpdate ? "Update Kavach in" : "Copy Kavach to"} ${short(places.kavach, places)}`);
  if (plan.entry) {
    const { now } = plan.entry;
    const file = short(places.claudeConfig, places);
    if (now === null) lines.push(`Add Kavach to Claude Code, for all your folders (${file})`);
    else lines.push(`Replace the Kavach that Claude Code uses now (${file}). "undo" puts it back:\n${commandOf(now)}`);
  }
  if (plan.rules.length > 0) {
    const stops = rulesFor(computer).filter(({ rule }) => plan.rules.includes(rule)).map(({ stops }) => stops);
    lines.push(`Add safety rules to Claude Code (${short(places.claudeSettings, places)}). Its file tools then can't:\n${stops.join("\n")}`);
  }
  return lines;
}

/** The changes with every detail, one paragraph each. */
export function describePlan(plan: Plan, computer: Computer): string[] {
  const { places } = computer;
  const parts: string[] = [];
  if (plan.files.length > 0) {
    parts.push(`Kavach's files\n  Copied to ${places.kavach}: the extension, its server and this program (${plan.files.length} files).`);
  }
  if (plan.entry) {
    const { now, wanted } = plan.entry;
    parts.push(
      `Claude Code, for all your folders\n  Claude's own command adds Kavach to "mcpServers" in ${places.claudeConfig}. It will start: ${commandOf(wanted)}` +
        (now === null ? "" : `\n  This replaces the Kavach that is there now: ${commandOf(now)}\n  "undo" puts that one back.`),
    );
  }
  if (plan.rules.length > 0) {
    const lines = rulesFor(computer).filter(({ rule }) => plan.rules.includes(rule)).map(({ rule, stops }) => `    ${rule}\n      Claude can't ${stops}.`);
    parts.push(`Safety rules, if you choose them\n  Added to ${places.claudeSettings}, as limits for Claude's own file tools:\n${lines.join("\n")}`);
  }
  if (plan.sandbox.isWanted) {
    parts.push(
      `Sandbox, only if you choose it\n  Added to the same file. It also puts a fence around the commands that Claude runs, in every folder. This can interrupt other work:\n` +
        "    - Commands can write only in the folder where you started Claude Code. Others, such as global installs, fail.\n" +
        "    - Commands may ask before they use the internet, or fail.\n" +
        "    - Claude can't run a command outside the fence, and won't start if the fence can't be put up.",
    );
  }
  if (plan.sandbox.isWanted) for (const value of plan.sandbox.inTheWay) parts.push(`  Your own setting stays: ${value}. The sandbox is weaker or off because of it.`);
  return parts;
}
