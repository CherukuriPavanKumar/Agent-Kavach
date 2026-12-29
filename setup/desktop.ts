// The clipboard, and the browser's window. All of it is only help: where it doesn't work, setup says what to do instead.
import { spawn } from "node:child_process";
import { lstat, readlink } from "node:fs/promises";
import path from "node:path";
import { MAC_APPS, type Browser } from "./browsers.ts";
import type { Places, System } from "./places.ts";
import { findProgram } from "./programs.ts";

const LONGEST_MS = 5000;
const STAYS_MS = 1500; // a browser that is still there after this has opened

type Here = Pick<Places, "system" | "home">;

/** Puts text in the clipboard. Gives false if there is no program for it here, or it didn't work. */
export async function copyText(text: string, here: Here, env: NodeJS.ProcessEnv): Promise<boolean> {
  if (here.system === "windows") {
    const powershell = await findProgram("powershell", here, env);
    // The text goes along as a variable, because PowerShell may read its input in another alphabet.
    const command = ["-NoProfile", "-NonInteractive", "-Command", "Set-Clipboard -Value $env:KAVACH_COPY"];
    return powershell !== null && (await start(powershell, command, { env: { ...env, KAVACH_COPY: text } })) === "ended";
  }
  const linux = [...(env.WAYLAND_DISPLAY ? [["wl-copy"]] : []), ...(env.DISPLAY ? [["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]] : [])];
  for (const [name, ...words] of here.system === "mac" ? [["pbcopy"]] : linux) {
    const file = await findProgram(name!, here, env);
    if (file && (await start(file, words, { env, input: text })) === "ended") return true;
  }
  return false;
}

/** Where the user adds the extension. */
export const extensionsPage = ({ name }: Browser) => (name === "Brave" ? "brave://extensions" : "chrome://extensions");

/**
 * Opens the page where extensions are added. Only macOS can do that ("page"). On Linux and Windows, Chrome refuses
 * this address from a program and opens an empty tab ("tab"), as tried with Chrome 158 and Brave 159.
 */
export async function openExtensionsPage(browser: Browser, here: Here, env: NodeJS.ProcessEnv): Promise<"page" | "tab" | "nothing"> {
  const address = extensionsPage(browser);
  if (here.system === "mac") {
    const open = await findProgram("open", here, env);
    return open && (await start(open, ["-a", MAC_APPS[browser.name], address], { env })) === "ended" ? "page" : "nothing";
  }
  return (await start(browser.program, [address], { env, isBrowser: true })) === "failed" ? "nothing" : "tab";
}

/** Whether the browser is open. It locks its folder for as long as it runs, and only that lock is looked at. */
export async function isRunning({ name, profile }: Browser, system: System): Promise<boolean> {
  const folder = name === "Brave" ? path.join(profile, "Brave-Browser") : profile;
  if (system === "windows") return lstat(path.join(folder, "User Data", "lockfile")).then(() => true, () => false);
  const owner = await readlink(path.join(folder, "SingletonLock")).catch(() => ""); // such as "laptop-4711"
  const id = Number(owner.split("-").at(-1));
  if (!id) return false;
  try {
    process.kill(id, 0); // only asks whether it exists
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"; // it does, but isn't ours
  }
}

type Options = { env: NodeJS.ProcessEnv; input?: string; isBrowser?: boolean };

/** Starts a program, and doesn't wait for anything that stays behind it. A browser may stay itself. */
function start(file: string, words: string[], { env, input = "", isBrowser = false }: Options): Promise<"ended" | "stays" | "failed"> {
  return new Promise((resolve) => {
    // A browser gets its own group, so that Ctrl+C in the terminal doesn't close it.
    const child = spawn(file, words, { env, stdio: ["pipe", "ignore", "ignore"], windowsHide: !isBrowser, detached: isBrowser });
    const timer = setTimeout(() => {
      if (!isBrowser) child.kill();
      child.unref();
      resolve(isBrowser ? "stays" : "failed");
    }, isBrowser ? STAYS_MS : LONGEST_MS);
    const end = (how: "ended" | "failed") => {
      clearTimeout(timer);
      resolve(how);
    };
    child.stdin.on("error", () => {}); // it may end without reading its input
    child.on("error", () => end("failed"));
    child.on("exit", (code) => end(code === 0 ? "ended" : "failed"));
    child.stdin.end(input);
  });
}
