// What setup and doctor need to know about this computer. Only looks, and changes nothing.
import { release } from "node:os";
import { findBrowsers, OLDEST_CHROME, type Browser } from "./browsers.ts";
import type { Places } from "./places.ts";
import { findProgram } from "./programs.ts";
import { sandboxProblem } from "./sandbox.ts";
import { isWsl, WSL_TEXT } from "./wsl.ts";

export const OLDEST_NODE = 22;

export type Computer = {
  places: Places;
  env: NodeJS.ProcessEnv;
  node: string; // its version
  browsers: Browser[];
  claude: string | null; // the program
  sandboxProblem: string | null; // why Claude Code's sandbox can't be offered
  isWsl: boolean;
  pack: string; // the folder with the files to install
};

export async function lookAround(places: Places, env: NodeJS.ProcessEnv, pack: string): Promise<Computer> {
  const [browsers, claude, problem] = await Promise.all([
    findBrowsers(places, env),
    findProgram("claude", places, env),
    sandboxProblem(places.system, env),
  ]);
  return { places, env, node: process.versions.node, browsers, claude, sandboxProblem: problem, isWsl: isWsl(process.platform, env, release()), pack };
}

export const isNodeNewEnough = (version: string) => Number(version.split(".")[0]) >= OLDEST_NODE;

export const oldNodeText = (version: string) =>
  `Node ${version} is too old. Kavach needs Node ${OLDEST_NODE} or newer.\nInstall it from https://nodejs.org, then run setup again.`;

/** Those that can run Kavach. One that doesn't say its version gets a try. */
export const usableBrowsers = ({ browsers }: Pick<Computer, "browsers">) => browsers.filter(({ version }) => version === null || version >= OLDEST_CHROME);

/** What must be there before Kavach can work, in words for the user. */
export function whatIsMissing({ node, browsers, isWsl }: Computer): string[] {
  if (isWsl && browsers.length === 0) return [WSL_TEXT];
  const missing: string[] = [];
  if (!isNodeNewEnough(node)) missing.push(oldNodeText(node));
  if (browsers.length === 0) missing.push("Kavach needs Chrome or Brave, and neither was found.\nInstall Chrome from https://www.google.com/chrome, then run setup again.");
  else if (usableBrowsers({ browsers }).length === 0) {
    const { name } = browsers[0]!;
    missing.push(
      `${browserNames(browsers)} is too old. Kavach needs version ${OLDEST_CHROME} or newer.\n` +
        `To update it, open ${name}'s menu, choose Help, then About ${name === "Chrome" ? "Google Chrome" : "Brave"}. Then run setup again.`,
    );
  }
  return missing;
}

export function browserNames(browsers: Browser[]): string {
  return browsers.map(({ name, version }) => (version === null ? name : `${name} ${version}`)).join(" and ");
}
