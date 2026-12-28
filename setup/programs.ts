// Finds other programs and runs them, on each system.
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";
import type { Places, System } from "./places.ts";

const RUN_MS = 30_000;

/** Looks in PATH (Windows writes it "Path"), then where Claude Code's installer puts it. Gives the full path, or null. */
export async function findProgram(name: string, { system, home }: Pick<Places, "system" | "home">, env: NodeJS.ProcessEnv): Promise<string | null> {
  const folders = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  if (name === "claude") folders.push(path.join(home, ".local", "bin"));
  const names = system === "windows" ? [`${name}.exe`, `${name}.cmd`] : [name]; // npm makes a .cmd file
  for (const folder of folders) {
    for (const file of names.map((name) => path.join(folder, name))) {
      if (await access(file, constants.X_OK).then(() => true, () => false)) return file;
    }
  }
  return null;
}

/** Windows can't start a .cmd file directly. It needs cmd.exe, which gets one line of text. */
export function commandFor(file: string, args: string[], system: System): { file: string; args: string[]; verbatim: boolean } {
  if (system !== "windows" || !file.toLowerCase().endsWith(".cmd")) return { file, args, verbatim: false };
  const words = [file, ...args];
  const bad = words.find((word) => /["%\r\n]/.test(word)); // cmd.exe gives these a meaning, even inside quotes
  if (bad !== undefined) throw new Error(`This can't be passed to a .cmd file: ${bad}`);
  return { file: "cmd.exe", args: ["/d", "/s", "/c", `"${words.map((word) => `"${word}"`).join(" ")}"`], verbatim: true };
}

export type Result = { code: number | null; output: string }; // no code if it couldn't start, or took too long

type RunOptions = { input?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv };

/** Runs a program to its end. Never throws because of the program. */
export function run(program: string, words: string[], system: System, { input = "", timeoutMs = RUN_MS, env = process.env }: RunOptions = {}): Promise<Result> {
  const { file, args, verbatim } = commandFor(program, words, system);
  return new Promise((resolve) => {
    const child = spawn(file, args, { env, timeout: timeoutMs, windowsHide: true, windowsVerbatimArguments: verbatim });
    let output = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    child.stdin.on("error", () => {}); // it may stop without reading its input
    child.on("error", (error) => resolve({ code: null, output: error.message }));
    child.on("close", (code) => resolve({ code, output }));
    child.stdin.end(input);
  });
}
