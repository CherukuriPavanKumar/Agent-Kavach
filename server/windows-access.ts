// Who may use a file on Windows. Node can't tell or set that, so Windows' own tools do.
//
// Accounts are compared by their numbers ("SIDs"), because their names change with the language of Windows.
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

// Like root on Linux, these two can get at every file anyway. Microsoft's own instructions for keys allow both.
const SYSTEM = "S-1-5-18";
const ADMINISTRATORS = "S-1-5-32-544";

/** Takes away what a folder inherited from the one above it, and allows only you. New files in it get the same. */
export async function allowOnlyYou(folder: string): Promise<void> {
  const you = /S-1-[\d-]+/.exec(await windowsTool("whoami.exe", ["/user", "/fo", "csv", "/nh"]))?.[0];
  if (!you) throw new Error("Windows didn't say which account this is");
  await windowsTool("icacls.exe", [folder, "/inheritance:r", "/grant:r", `*${you}:(OI)(CI)F`]);
}

/** Whether ordinary other accounts are kept out of a file. Fails if Windows doesn't say. */
export async function isOnlyYours(file: string): Promise<boolean> {
  // Uses .NET directly: PowerShell's own command for this can be missing, depending on what started us.
  const script = `
    $ErrorActionPreference = 'Stop'
    $sid = [Security.Principal.SecurityIdentifier]
    [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    foreach ($rule in [IO.File]::GetAccessControl($env:KAVACH_FILE, 'Access').GetAccessRules($true, $true, $sid)) {
      if ($rule.AccessControlType -eq 'Allow') { $rule.IdentityReference.Value }
    }`;
  const words = ["-NoProfile", "-NonInteractive", "-Command", script];
  const answer = await windowsTool("WindowsPowerShell\\v1.0\\powershell.exe", words, { KAVACH_FILE: file });
  const [you, ...allowed] = answer.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!you?.startsWith("S-1-")) throw new Error("Windows didn't say who may read the pairing key");
  return ordinaryOthers(allowed, you).length === 0;
}

/** Those who shouldn't be able to use the file. */
export function ordinaryOthers(allowed: string[], you: string): string[] {
  return allowed.filter((sid) => ![you, SYSTEM, ADMINISTRATORS].includes(sid));
}

/** By its full path, because Git for Windows has another "whoami". */
async function windowsTool(name: string, words: string[], more: NodeJS.ProcessEnv = {}): Promise<string> {
  const tool = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", name);
  return (await promisify(execFile)(tool, words, { windowsHide: true, env: { ...process.env, ...more } })).stdout;
}
