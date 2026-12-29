// Finds Chrome and Brave, and which Chrome version they are.
import { access, readdir } from "node:fs/promises";
import path from "node:path";
import type { BrowserName, Places } from "./places.ts";
import { findProgram, run } from "./programs.ts";

/** The oldest that can run Kavach. The same as "minimum_chrome_version" in the extension's manifest. */
export const OLDEST_CHROME = 140;

export type Browser = { name: BrowserName; version: number | null; profile: string; program: string };

const linuxNames = { Chrome: ["google-chrome", "google-chrome-stable"], Brave: ["brave-browser", "brave"] };
export const MAC_APPS = { Chrome: "Google Chrome", Brave: "Brave Browser" };
const windowsFolders = { Chrome: ["Google", "Chrome"], Brave: ["BraveSoftware", "Brave-Browser"] };

export async function findBrowsers(places: Places, env: NodeJS.ProcessEnv): Promise<Browser[]> {
  const found: Browser[] = [];
  for (const name of ["Chrome", "Brave"] as const) {
    const here = await lookFor(name, places, env);
    if (here) found.push({ name, ...here, profile: places.profiles[name] });
  }
  return found;
}

type Found = Pick<Browser, "version" | "program">;

/** Null if it isn't there. Its version is null if it doesn't say it. */
async function lookFor(name: BrowserName, places: Places, env: NodeJS.ProcessEnv): Promise<Found | null> {
  if (places.system === "windows") return onWindows(name, env);
  const program = places.system === "mac" ? await macProgram(name, places) : await linuxProgram(name, places, env);
  if (!program) return null;
  const { output } = await run(program, ["--version"], places.system);
  return { version: majorOf(output), program };
}

async function linuxProgram(name: BrowserName, places: Places, env: NodeJS.ProcessEnv): Promise<string | null> {
  for (const program of linuxNames[name]) {
    const file = await findProgram(program, places, env);
    if (file) return file;
  }
  return null;
}

async function macProgram(name: BrowserName, { home }: Places): Promise<string | null> {
  const app = MAC_APPS[name];
  for (const folder of ["/Applications", path.join(home, "Applications")]) {
    const file = path.join(folder, `${app}.app`, "Contents", "MacOS", app);
    if (await access(file).then(() => true, () => false)) return file;
  }
  return null;
}

/** On Windows, "--version" opens a window. But the version is the name of a folder beside the program. */
async function onWindows(name: BrowserName, env: NodeJS.ProcessEnv): Promise<Found | null> {
  for (const base of [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]) {
    if (!base) continue;
    const folder = path.join(base, ...windowsFolders[name], "Application");
    const files = await readdir(folder).catch(() => []);
    const program = files.find((file) => /^(chrome|brave)\.exe$/i.test(file));
    if (!program) continue;
    const versions = files.map(majorOf).filter((version) => version !== null);
    // After an update, the old one stays for a while.
    return { version: versions.length > 0 ? Math.max(...versions) : null, program: path.join(folder, program) };
  }
  return null;
}

function majorOf(text: string): number | null {
  const found = /(\d+)\.\d+\.\d+/.exec(text);
  return found ? Number(found[1]) : null;
}
