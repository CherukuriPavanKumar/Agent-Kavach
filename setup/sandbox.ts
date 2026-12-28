// Finds out whether Claude Code's sandbox can work here.
import type { System } from "./places.ts";
import { findProgram, run } from "./programs.ts";

/** Why the sandbox can't be offered, in words for the user, or null if it can. */
export async function sandboxProblem(system: System, env: NodeJS.ProcessEnv): Promise<string | null> {
  if (system === "windows") return "Claude Code's sandbox doesn't run on Windows itself, only on macOS, Linux and WSL 2.";
  if (system === "mac") return null; // macOS has all it needs

  const find = (name: string) => findProgram(name, { system, home: "" }, env);
  const bubblewrap = await find("bwrap");
  const missing = [bubblewrap ? "" : "bubblewrap", (await find("socat")) ? "" : "socat"].filter(Boolean);
  if (missing.length > 0) {
    return `The sandbox needs ${missing.join(" and ")}, which isn't installed. Install it with your package manager, then run setup again.`;
  }
  // Some systems, such as Ubuntu, have it but don't let it start.
  const { code } = await run(bubblewrap!, ["--ro-bind", "/", "/", "--unshare-all", "true"], system, { env, timeoutMs: 5000 });
  if (code === 0) return null;
  return "The sandbox can't start here, because this system blocks bubblewrap. See https://code.claude.com/docs/en/sandbox-troubleshooting";
}
