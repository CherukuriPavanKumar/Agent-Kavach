// Keeps the pairing key in a file that only your own user account can read.
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

function folder(): string {
  return process.env.KAVACH_HOME ?? path.join(homedir(), ".config", "kavach");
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

export async function writeKey(key: string): Promise<void> {
  await mkdir(folder(), { recursive: true, mode: 0o700 });
  await chmod(folder(), 0o700); // in case the folder already existed
  await rm(file(), { force: true }); // a new file always gets the mode below; an old one keeps its own
  await writeFile(file(), key, { mode: 0o600 });
}
