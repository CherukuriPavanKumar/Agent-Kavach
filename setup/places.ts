// Where things are on each system.
import path from "node:path";

export type System = "linux" | "mac" | "windows";
export type BrowserName = "Chrome" | "Brave";

export type Places = {
  system: System;
  home: string;
  kavach: string; // the extension, the server and this program
  keyFolder: string; // the same as in server/key-file.ts
  claudeSettings: string;
  claudeConfig: string; // where Claude Code keeps its MCP servers
  profiles: Record<BrowserName, string>; // everything the browser keeps, so also Kavach's vault
};

const systems: Partial<Record<NodeJS.Platform, System>> = { linux: "linux", darwin: "mac", win32: "windows" };

/** Gives null for a system that Kavach doesn't support. */
/** A variable that is set but empty counts as not set, so this uses "||". */
export function findPlaces({ platform, env, home }: { platform: NodeJS.Platform; env: NodeJS.ProcessEnv; home: string }): Places | null {
  const system = systems[platform];
  if (!system) return null;
  const { join } = pathsOf(system);
  const claude = env.CLAUDE_CONFIG_DIR;
  return {
    system,
    home,
    kavach: join(home, "Kavach"),
    keyFolder: env.KAVACH_HOME || join(home, ".config", "kavach"),
    claudeSettings: join(claude || join(home, ".claude"), "settings.json"),
    claudeConfig: join(claude || home, ".claude.json"),
    profiles: profiles(system, env, home),
  };
}

function profiles(system: System, env: NodeJS.ProcessEnv, home: string): Places["profiles"] {
  const { join } = pathsOf(system);
  if (system === "windows") {
    const local = env.LOCALAPPDATA || join(home, "AppData", "Local");
    return { Chrome: join(local, "Google", "Chrome"), Brave: join(local, "BraveSoftware") };
  }
  if (system === "mac") {
    const support = join(home, "Library", "Application Support");
    return { Chrome: join(support, "Google", "Chrome"), Brave: join(support, "BraveSoftware") };
  }
  const config = env.CHROME_CONFIG_HOME || env.XDG_CONFIG_HOME || join(home, ".config");
  return { Chrome: join(config, "google-chrome"), Brave: join(config, "BraveSoftware") };
}

/** A path for the user to read, with "~" for their own folder. */
export function short(file: string, { home }: Pick<Places, "home">): string {
  return file.startsWith(home) ? `~${file.slice(home.length)}` : file;
}

/** A folder and everything in it, as Claude Code's permission rules write it, always with forward slashes. */
export function ruleFor(folder: string, { system, home }: Places): string {
  const paths = pathsOf(system);
  const inHome = paths.relative(home, folder);
  const isInHome = !inHome.startsWith("..") && !paths.isAbsolute(inHome);
  if (isInHome) return `~/${inHome.replaceAll("\\", "/")}/**`;
  if (system === "windows") return `//${folder[0]!.toLowerCase()}${folder.slice(2).replaceAll("\\", "/")}/**`; // D:\x is //d/x
  return `/${folder}/**`; // which starts with a slash of its own
}

function pathsOf(system: System): typeof path.posix {
  return system === "windows" ? path.win32 : path.posix;
}
