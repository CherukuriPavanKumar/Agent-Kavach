// Keeps the pairing key in a file that only your own user account can read.
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { allowOnlyYou, isOnlyYours } from "./windows-access.ts";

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
  await writeFile(next, "", { mode: 0o600 }); // on Windows it gets those of the folder
  if (onWindows && !(await isOnlyYours(next))) {
    await rm(next);
    throw new Error(`Windows lets other accounts read the folder ${folder()}, so no key was saved. Remove their access to it, then try again.`);
  }
  await writeFile(next, key);
  await rename(next, file());
}

/** Whether other accounts are kept out of the key file, except those that can read every file: root, or Windows' administrators. */
export async function isKeyPrivate(): Promise<boolean> {
  return onWindows ? isOnlyYours(file()) : ((await stat(file())).mode & 0o077) === 0;
}
