// Reads and changes a JSON file that belongs to the user, and backs it up first.
import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/** Gives null if there is no such file. Fails, with words for the user, if it isn't valid JSON. */
export async function readJson(file: string): Promise<unknown> {
  const text = await readText(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${file} isn't valid JSON, so it stays as it is. Correct it first, then run this again.`);
  }
}

/** Copies a file, with its permissions. Gives the copy's name, or null if there is no such file. */
export async function backUp(file: string, now: Date): Promise<string | null> {
  if ((await readText(file)) === null) return null;
  const base = `${file}.before-kavach-${now.toISOString().slice(0, 19).replaceAll(":", "-")}`;
  for (let i = 1; ; i++) {
    const copy = i === 1 ? base : `${base}-${i}`;
    try {
      await copyFile(file, copy, constants.COPYFILE_EXCL); // never over an earlier backup
      return copy;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

/** Writes the whole file at once, so that a crash can't leave half of it. Keeps its indentation and permissions. */
export async function writeJson(file: string, value: unknown): Promise<void> {
  const old = await readText(file);
  const real = old === null ? file : await realpath(file); // it may be a link to a file elsewhere
  const indent = /^[ \t]+(?=")/m.exec(old ?? "")?.[0] ?? "  ";
  const mode = old === null ? 0o600 : (await stat(real)).mode;
  await mkdir(path.dirname(real), { recursive: true });
  const next = `${real}.kavach-new`;
  await rm(next, { force: true }); // one left by an interrupted setup would keep its own permissions
  await writeFile(next, `${JSON.stringify(value, null, indent)}\n`, { mode });
  await rename(next, real);
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const isLink = await lstat(file).then((found) => found.isSymbolicLink(), () => false);
    if (isLink) throw new Error(`${file} is a link to a file that isn't there, so it stays as it is. Correct it first, then run this again.`);
    return null;
  }
}
