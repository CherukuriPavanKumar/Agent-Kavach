// Keeps the pairing key in a file that only your own user account can read.
import { execFile } from "node:child_process";
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const onWindows = process.platform === "win32";

function folder(): string {
  return process.env.KAVACH_HOME || path.join(homedir(), ".config", "kavach");
}

function file(): string {
  return path.join(folder(), "pairing.key");
}

/** The saved key, or null if Kavach isn't paired yet. */
export async function readKey(): Promise<string | null> {
  try {
    return (await readFile(file(), "utf8")).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; // there is no such file
    throw error;
  }
}

/** Replaces the key in one step, so that the old one stays if anything goes wrong. */
export async function writeKey(key: string): Promise<void> {
  await mkdir(folder(), { recursive: true, mode: 0o700 });
  if (onWindows) await allowOnlyYou(folder());
  else await chmod(folder(), 0o700); // in case the folder already existed
  const next = `${file()}.new`;
  await rm(next, { force: true }); // a new file always gets the permissions below; an old one keeps its own
  await writeFile(next, key, { mode: 0o600 }); // on Windows it gets those of the folder
  await rename(next, file());
}

/** Whether other accounts on this computer are kept out of the key file. */
export async function isKeyPrivate(): Promise<boolean> {
  if (!onWindows) return ((await stat(file())).mode & 0o077) === 0;
  const list = await windowsTool("icacls.exe", [file()]); // one "account:(rights)" for each account that may use it
  return list.match(/:\(/g)?.length === 1;
}

/** Node can't set Windows permissions, so its own tools do. New files in the folder get the same ones. */
async function allowOnlyYou(folder: string): Promise<void> {
  const you = /S-1-[\d-]+/.exec(await windowsTool("whoami.exe", ["/user", "/fo", "csv", "/nh"]))?.[0]; // your account's number
  if (!you) throw new Error("Windows didn't say which account this is");
  await windowsTool("icacls.exe", [folder, "/inheritance:r", "/grant:r", `*${you}:(OI)(CI)F`]);
}

/** By its full path, because Git for Windows has another "whoami". */
async function windowsTool(name: string, args: string[]): Promise<string> {
  const tool = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", name);
  return (await promisify(execFile)(tool, args, { windowsHide: true })).stdout;
}
