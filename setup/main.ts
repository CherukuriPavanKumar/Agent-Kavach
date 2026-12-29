// The program that users run: setup, doctor and undo.
import { homedir } from "node:os";
import { EXAMPLE, STEPS, stepNumber } from "../shared/start.ts";
import { isNodeNewEnough, lookAround, oldNodeText, type Computer } from "./computer.ts";
import { connectBrowser } from "./connect.ts";
import { filesToChange } from "./copy-files.ts";
import { doctor, examine, tell } from "./doctor.ts";
import { findPlaces } from "./places.ts";
import { pathIn } from "./plan.ts";
import { install, otherAgents } from "./setup.ts";
import { isPerson, terminal } from "./terminal.ts";
import { undo } from "./undo.ts";

const HELP = `Agent Kavach hides your personal data from AI agents, and types your passwords itself.

  setup    installs Kavach in 4 steps. It shows every change first, and asks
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
    terminal.say(oldNodeText(process.versions.node));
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
  terminal.say("Kavach setup");
  const newFiles = await filesToChange(computer.pack, computer.places.kavach, []);
  if (!(await install(terminal, computer))) return false;
  const isNew = newFiles.some((file) => file.startsWith("extension/"));
  const connection = await connectBrowser(terminal, computer, { signal: new AbortController().signal, isNew });

  const problems = (await examine(computer, connection)).filter(({ state }) => state === "problem");
  if (problems.length > 0) {
    terminal.say("\nNot everything works yet:\n");
    tell(terminal, problems);
    return false;
  }
  terminal.heading(`${stepNumber("passphrase")}: ${STEPS.passphrase}`);
  terminal.say(lastWords(computer));
  return true;
}

function lastWords(computer: Computer): string {
  const program = `node "${pathIn(computer.places, "kavach.mjs")}"`;
  const next = computer.claude
    ? `Then restart Claude Code, and paste this:

  ${EXAMPLE}`
    : `Then copy this into your agent's MCP settings, and restart it:

${otherAgents(computer)}`;
  return `This last step is in Kavach's panel, not here. If you did it before, it's done.

${next}

You can close this window. For later:

  To check Kavach   ${program} doctor
  To remove it      ${program} undo`;
}

try {
  if (!(await main(process.argv[2]))) process.exitCode = 1;
} catch (error) {
  terminal.say(`\nIt stopped: ${(error as Error).message}\nWhen that is solved, run it again. It goes on where it stopped.`);
  process.exitCode = 1;
}
