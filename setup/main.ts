// The program that users run: setup, doctor and undo.
import { homedir } from "node:os";
import { isNodeNewEnough, lookAround, OLDEST_NODE, type Computer } from "./computer.ts";
import { connectBrowser } from "./connect.ts";
import { filesToChange } from "./copy-files.ts";
import { doctor, examine, tell } from "./doctor.ts";
import { findPlaces } from "./places.ts";
import { pathIn } from "./plan.ts";
import { install } from "./setup.ts";
import { isPerson, terminal } from "./terminal.ts";
import { undo } from "./undo.ts";

const HELP = `Agent Kavach hides your personal data from AI agents, and types your passwords itself.

  setup    installs Kavach. It shows every change first, and asks once
  doctor   finds common problems. It changes nothing
  undo     removes what setup added. Your vault stays`;

const REFUSED = `Run this yourself, in your own terminal. An agent can't do it for you, because it changes your settings.
On Windows, use PowerShell or Windows Terminal. Nothing was changed.`;

async function main(command: string | undefined): Promise<boolean> {
  if (command === undefined || command === "help" || command === "--help") {
    terminal.say(HELP);
    return true;
  }
  if (!["setup", "doctor", "undo"].includes(command)) {
    terminal.say(`There is no command "${command}".\n\n${HELP}`);
    return false;
  }
  if (!isNodeNewEnough(process.versions.node)) {
    terminal.say(`Kavach needs Node ${OLDEST_NODE} or newer, and this is Node ${process.versions.node}. Get it at https://nodejs.org.`);
    return false;
  }
  const places = findPlaces({ platform: process.platform, env: process.env, home: homedir() });
  if (!places) {
    terminal.say("Kavach works on Linux, macOS and Windows. This system is none of them.");
    return false;
  }
  if (command !== "doctor" && !isPerson(process.env)) {
    terminal.say(REFUSED);
    return false;
  }
  const computer = await lookAround(places, process.env, import.meta.dirname);
  if (command === "doctor") return doctor(terminal, computer);
  if (command === "undo") return undo(terminal, computer);
  return setup(computer);
}

async function setup(computer: Computer): Promise<boolean> {
  terminal.say("Kavach setup\n");
  const newFiles = await filesToChange(computer.pack, computer.places.kavach, []);
  if (!(await install(terminal, computer))) return false;
  const isNew = newFiles.some((file) => file.startsWith("extension/"));
  const connection = await connectBrowser(terminal, computer, { signal: new AbortController().signal, isNew });

  terminal.say("\nThe result:\n");
  const findings = await examine(computer, connection);
  tell(terminal, findings);
  terminal.say(lastWords(computer));
  return findings.every(({ state }) => state !== "problem");
}

function lastWords({ places, claude }: Computer): string {
  const config = { mcpServers: { kavach: { command: process.execPath, args: [pathIn(places, "server.mjs")] } } };
  const program = `node "${pathIn(places, "kavach.mjs")}"`;
  const first = claude
    ? `Next:
  1. In Kavach's panel, choose a passphrase. Setup never asks for it
  2. Start Claude Code again, in any folder
  3. Try this, which is safe: "Open https://example.com with Kavach and tell me the heading"
`
    : "Next: in Kavach's panel, choose a passphrase. Setup never asks for it.\n";
  return `
${first}
For another agent, copy this into its MCP settings:
${JSON.stringify(config, null, 2)}

If something doesn't work:  ${program} doctor
To remove it again:         ${program} undo`;
}

try {
  if (!(await main(process.argv[2]))) process.exitCode = 1;
} catch (error) {
  terminal.say(`\nIt stopped: ${(error as Error).message}`);
  process.exitCode = 1;
}
