// Finds Chrome and Brave, and which Chrome version they are.
import { access, readdir } from "node:fs/promises";
import path from "node:path";
import type { BrowserName, Places } from "./places.ts";
import { findProgram, run } from "./programs.ts";

/** The oldest that can run Kavach. The same as "minimum_chrome_version" in the extension's manifest. */
export const OLDEST_CHROME = 140;

export type Browser = { name: BrowserName; version: number | null; profile: string };

const linuxNames = { Chrome: ["google-chrome", "google-chrome-stable"], Brave: ["brave-browser", "brave"] };
const macNames = { Chrome: "Google Chrome", Brave: "Brave Browser" };
const windowsFolders = { Chrome: ["Google", "Chrome"], Brave: ["BraveSoftware", "Brave-Browser"] };

export async function findBrowsers(places: Places, env: NodeJS.ProcessEnv): Promise<Browser[]> {
  const found: Browser[] = [];
  for (const name of ["Chrome", "Brave"] as const) {
    const version = await versionOf(name, places, env);
    if (version !== undefined) found.push({ name, version, profile: places.profiles[name] });
  }
  return found;
}

/** Undefined if it isn't there, and null if it doesn't say its version. */
async function versionOf(name: BrowserName, places: Places, env: NodeJS.ProcessEnv): Promise<number | null | undefined> {
  if (places.system === "windows") return windowsVersion(name, env);
  const program = places.system === "mac" ? await macProgram(name, places) : await linuxProgram(name, places, env);
  if (!program) return undefined;
  const { output } = await run(program, ["--version"], places.system);
  return majorOf(output);
}

async function linuxProgram(name: BrowserName, places: Places, env: NodeJS.ProcessEnv): Promise<string | null> {
  for (const program of linuxNames[name]) {
    const file = await findProgram(program, places, env);
    if (file) return file;
  }
  return null;
}

async function macProgram(name: BrowserName, { home }: Places): Promise<string | null> {
  const app = macNames[name];
  for (const folder of ["/Applications", path.join(home, "Applications")]) {
    const file = path.join(folder, `${app}.app`, "Contents", "MacOS", app);
    if (await access(file).then(() => true, () => false)) return file;
  }
  return null;
}

/** On Windows, "--version" opens a window. But the version is the name of a folder beside the program. */
async function windowsVersion(name: BrowserName, env: NodeJS.ProcessEnv): Promise<number | null | undefined> {
  for (const base of [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]) {
    if (!base) continue;
    const files = await readdir(path.join(base, ...windowsFolders[name], "Application")).catch(() => []);
    if (!files.some((file) => /^(chrome|brave)\.exe$/i.test(file))) continue;
    const versions = files.map(majorOf).filter((version) => version !== null);
    return versions.length > 0 ? Math.max(...versions) : null; // after an update, the old one stays for a while
  }
  return undefined;
}

function majorOf(text: string): number | null {
  const found = /(\d+)\.\d+\.\d+/.exec(text);
  return found ? Number(found[1]) : null;
}
