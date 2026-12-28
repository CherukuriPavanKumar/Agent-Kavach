// Copies Kavach's own files to their fixed folder.
import { chmod, copyFile, mkdir, readdir, readFile, rm, rmdir } from "node:fs/promises";
import path from "node:path";

const parts = ["LICENSE", "OTHER-LICENSES", "kavach.mjs", "server.mjs", "extension"];

/**
 * Makes "to" hold the same files as the package in "from". "before" lists the ones that setup put there earlier:
 * those that are no longer needed are removed, and any other file is left alone.
 */
export async function copyFiles(from: string, to: string, before: string[]): Promise<{ files: string[]; changed: string[] }> {
  const files = await listFiles(from);
  if (path.resolve(from) === path.resolve(to)) return { files, changed: [] };
  const changed: string[] = [];
  for (const file of files) {
    const [source, target] = [path.join(from, file), path.join(to, file)];
    const [wanted, there] = [await readFile(source), await readFile(target).catch(() => null)];
    if (there?.equals(wanted)) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
    await chmod(target, 0o644);
    changed.push(file);
  }
  const old = before.filter((file) => !files.includes(file));
  await removeFiles(to, old);
  return { files, changed: [...changed, ...old].sort() };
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
