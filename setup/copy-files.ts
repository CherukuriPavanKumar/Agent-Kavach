// Copies Kavach's own files to their fixed folder.
import { chmod, copyFile, mkdir, readdir, readFile, rm, rmdir } from "node:fs/promises";
import path from "node:path";

const parts = ["LICENSE", "OTHER-LICENSES", "kavach.mjs", "server.mjs", "extension"];

/** The files that are new or different, and those of "before" that aren't needed any more. */
export async function filesToChange(from: string, to: string, before: string[]): Promise<string[]> {
  if (path.resolve(from) === path.resolve(to)) return []; // the program runs from the folder it installs to
  const files = await listFiles(from);
  const changed = before.filter((file) => !files.includes(file));
  for (const file of files) {
    const there = await readFile(path.join(to, file)).catch(() => null);
    if (!there?.equals(await readFile(path.join(from, file)))) changed.push(file);
  }
  return changed.sort();
}

/**
 * Makes "to" hold the same files as the package in "from". "before" lists the ones that setup put there earlier:
 * those that are no longer needed are removed, and any other file is left alone.
 */
export async function copyFiles(from: string, to: string, before: string[]): Promise<{ files: string[]; changed: string[] }> {
  const files = await listFiles(from);
  const changed = await filesToChange(from, to, before);
  for (const file of changed.filter((file) => files.includes(file))) {
    const target = path.join(to, file);
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(path.join(from, file), target);
    await chmod(target, 0o644);
  }
  await removeFiles(to, changed.filter((file) => !files.includes(file)));
  return { files, changed };
}

/** Removes these files, and the folders that are empty then. */
export async function removeFiles(from: string, files: string[]): Promise<void> {
  for (const file of files) {
    await rm(path.join(from, file), { force: true });
    for (let folder = path.dirname(file); folder !== "."; folder = path.dirname(folder)) {
      if (!(await rmdir(path.join(from, folder)).then(() => true, () => false))) break; // something else is in it
    }
  }
}

/** The files that users need, with forward slashes on every system. */
export async function listFiles(from: string): Promise<string[]> {
  const all = await readdir(from, { recursive: true, withFileTypes: true });
  return all
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(from, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .filter((file) => parts.includes(file.split("/")[0]!))
    .sort();
}
