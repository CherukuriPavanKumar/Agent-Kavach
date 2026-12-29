// The doctor command: finds common problems, and says how to solve them. Only looks, and never shows the key.
import { existsSync } from "node:fs";
import path from "node:path";
import { checkConnection, type Connection } from "../server/check.ts";
import { isKeyPrivate, readKey } from "../server/key-file.ts";
import { PORT } from "../shared/config.ts";
import { foldersWithTheirOwn, readEntry, sameEntry } from "./claude.ts";
import { browserNames, whatIsMissing, type Computer } from "./computer.ts";
import { entryFor, pathIn, readSettings, rulesFor } from "./plan.ts";
import { run } from "./programs.ts";
import { readRecord } from "./record.ts";
import type { Terminal } from "./terminal.ts";

export type Finding = { state: "fine" | "note" | "problem"; text: string };

const connections: Record<Connection, Finding> = {
  connected: { state: "fine", text: "Pairing: the browser and this computer are connected" },
  busy: { state: "note", text: `Pairing: can't be checked now, because port ${PORT} is in use. Usually that is an agent using Kavach, which is fine. If no agent is running, restart the computer` },
  no_key: { state: "problem", text: "Pairing: not paired yet. Run setup again, and follow it in Kavach's panel" },
  wrong_key: { state: "problem", text: "Pairing: the browser is paired with another key, or not at all. Run setup again to pair" },
  nobody: { state: "problem", text: "Pairing: the browser didn't answer. Start it, open Kavach's panel, and look for Kavach at chrome://extensions" },
};

/** Everything that can be checked. "connection" is given if the caller has just checked it. */
export async function examine(computer: Computer, connection?: Connection): Promise<Finding[]> {
  const { node, browsers } = computer;
  const missing = whatIsMissing(computer);
  const parts = [
    missing.length > 0
      ? missing.map((text): Finding => ({ state: "problem", text }))
      : [{ state: "fine", text: `Node ${node}, ${browserNames(browsers)}` } as Finding],
    await examineFiles(computer),
    await examineClaude(computer),
    await examineKey(),
    [connections[connection ?? (await checkConnection())]],
  ];
  return parts.flat();
}

/** Gives true if there is no problem. */
export async function doctor(terminal: Terminal, computer: Computer): Promise<boolean> {
  terminal.say("Checking. This can take half a minute.\n");
  const findings = await examine(computer);
  tell(terminal, findings);
  const problems = findings.filter(({ state }) => state === "problem").length;
  terminal.say(problems === 0 ? "\nNo problems found." : `\n${problems} ${problems === 1 ? "problem" : "problems"} found.`);
  return problems === 0;
}

export function tell(terminal: Terminal, findings: Finding[]): void {
  const marks = { fine: "  ok      ", note: "  note    ", problem: "  PROBLEM " };
  for (const { state, text } of findings) terminal.say(marks[state] + text.replaceAll("\n", `\n${" ".repeat(10)}`));
}

async function examineFiles({ places }: Computer): Promise<Finding[]> {
  const record = await readRecord(places.kavach).catch(() => null);
  if (!record) return [{ state: "note", text: `Files: setup hasn't put Kavach in ${places.kavach}` }];
  const gone = record.files.filter((file) => !existsSync(path.join(places.kavach, file)));
  if (gone.length > 0) return [{ state: "problem", text: `Files: missing in ${places.kavach}: ${gone.join(", ")}. Run setup again` }];
  return [{ state: "fine", text: `Files: complete in ${places.kavach}` }];
}

async function examineClaude(computer: Computer): Promise<Finding[]> {
  const { places, claude } = computer;
  if (!claude) return [{ state: "note", text: "Claude Code: not found" }];
  const findings: Finding[] = [];
  try {
    const entry = await readEntry(places);
    if (entry === null) findings.push({ state: "problem", text: "Claude Code doesn't know Kavach. Run setup again" });
    else findings.push(await examineServer(entry, computer));
    for (const folder of await foldersWithTheirOwn(places)) {
      findings.push({ state: "note", text: `Claude Code uses another Kavach in ${folder}, because that folder has its own entry` });
    }
    const deny = (await readSettings(places)).permissions?.deny ?? [];
    const missing = rulesFor(computer).filter(({ rule }) => !deny.includes(rule));
    if (missing.length === 0) findings.push({ state: "fine", text: "Safety rules: all there" });
    else findings.push({ state: "note", text: `Safety rules: Claude's file tools can ${missing.map(({ stops }) => stops).join(", and ")}. Setup can add the rules` });
  } catch (error) {
    findings.push({ state: "problem", text: (error as Error).message }); // a damaged settings file
  }
  return findings;
}

/** Starts the server as Claude Code would, but away from the key, so that it can't disturb a running agent. */
async function examineServer(entry: unknown, { places, env }: Computer): Promise<Finding> {
  const { command, args = [] } = entry as { command?: string; args?: string[] };
  if (!command) return { state: "problem", text: "Claude Code has an entry for Kavach that isn't a program. Run setup again" };
  const { code, output } = await run(command, args, places.system, { env: { ...env, KAVACH_HOME: pathIn(places, "no-key") }, timeoutMs: 10_000 });
  if (code !== 0) return { state: "problem", text: `Claude Code can't start Kavach's server: ${output.trim().split("\n")[0]}` };
  if (sameEntry(entry, entryFor(places))) return { state: "fine", text: "Claude Code: starts Kavach's server, in all folders" };
  return { state: "note", text: `Claude Code: starts a Kavach that setup didn't install: ${[command, ...args].join(" ")}` };
}

async function examineKey(): Promise<Finding[]> {
  if (!(await readKey())) return []; // the connection says it
  const isPrivate = await isKeyPrivate().catch(() => null);
  if (isPrivate === null) return [{ state: "problem", text: "Pairing key: couldn't find out which accounts can read it" }];
  if (isPrivate) return [{ state: "fine", text: "Pairing key: ordinary other accounts can't read it" }];
  return [{ state: "problem", text: "Pairing key: other accounts on this computer can read it. Run setup again, and press \"Pair again\" in Kavach's panel" }];
}
