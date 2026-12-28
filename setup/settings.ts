// Adds Kavach's rules to Claude Code's settings, and takes exactly those out again.
// It never changes a value that is there already. Nothing here touches a file.

export type Settings = {
  permissions?: { deny?: string[]; [other: string]: unknown };
  sandbox?: { credentials?: { files?: { path: string; mode: string }[]; [other: string]: unknown }; [other: string]: unknown };
  [other: string]: unknown;
};

/** "sandbox" lists the folders that commands in the sandbox can't open, or is null for no sandbox. */
export type Wanted = { deny: string[]; sandbox: string[] | null };

/** What was added. "made" lists the lists and groups that weren't there before. */
export type Added = { deny: string[]; sandbox: string[]; folders: string[]; made: string[] };
export const NOTHING_ADDED: Added = { deny: [], sandbox: [], folders: [], made: [] };

const sandboxValues: Record<string, boolean> = { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false };

type Group = Record<string, unknown>;

/** Gives new settings. "inTheWay" lists the user's own values that say something else, and stay. */
export function addSettings(before: Settings, wanted: Wanted): { after: Settings; added: Added; inTheWay: string[] } {
  checkShape(before);
  const after = structuredClone(before);
  const added = structuredClone(NOTHING_ADDED);
  const inTheWay: string[] = [];
  /** A group or list inside another, made if it isn't there. */
  const inside = <T>(group: Group, name: string, place: string, empty: T): T => {
    if (!(name in group)) {
      group[name] = empty;
      added.made.push(place);
    }
    return group[name] as T;
  };

  const newRules = wanted.deny.filter((rule) => !before.permissions?.deny?.includes(rule));
  if (newRules.length > 0) {
    const permissions = inside<Group>(after, "permissions", "permissions", {});
    inside<string[]>(permissions, "deny", "permissions.deny", []).push(...newRules);
    added.deny = newRules;
  }

  if (wanted.sandbox && before.sandbox?.enabled === false) inTheWay.push("sandbox.enabled is false");
  else if (wanted.sandbox) {
    const sandbox = inside<Group>(after, "sandbox", "sandbox", {});
    for (const [name, value] of Object.entries(sandboxValues)) {
      if (!(name in sandbox)) {
        sandbox[name] = value;
        added.sandbox.push(name);
      } else if (sandbox[name] !== value) inTheWay.push(`sandbox.${name} is ${JSON.stringify(sandbox[name])}`);
    }
    const known = before.sandbox?.credentials?.files ?? [];
    added.folders = wanted.sandbox.filter((folder) => !known.some(({ path }) => path === folder));
    if (added.folders.length > 0) {
      const credentials = inside<Group>(sandbox, "credentials", "sandbox.credentials", {});
      const files = inside<{ path: string; mode: string }[]>(credentials, "files", "sandbox.credentials.files", []);
      files.push(...added.folders.map((path) => ({ path, mode: "deny" })));
    }
  }
  return { after, added, inTheWay };
}

/** Gives settings without what setup added. What the user has changed since then stays. */
export function removeSettings(before: Settings, added: Added): Settings {
  checkShape(before);
  const after = structuredClone(before);
  const { permissions, sandbox } = after;
  if (permissions?.deny) permissions.deny = permissions.deny.filter((rule) => !added.deny.includes(rule));
  for (const name of added.sandbox) if (sandbox && sandbox[name] === sandboxValues[name]) delete sandbox[name];
  if (sandbox?.credentials?.files) {
    sandbox.credentials.files = sandbox.credentials.files.filter(({ path, mode }) => !(mode === "deny" && added.folders.includes(path)));
  }
  // The inner ones first, so that an outer one can be empty too.
  for (const place of [...added.made].sort((a, b) => b.length - a.length)) removeIfEmpty(after, place.split("."));
  return after;
}

/** What two runs of setup added together. */
export function joinAdded(first: Added, second: Added): Added {
  const join = (name: keyof Added) => [...new Set([...first[name], ...second[name]])];
  return { deny: join("deny"), sandbox: join("sandbox"), folders: join("folders"), made: join("made") };
}

function removeIfEmpty(settings: Group, place: string[]): void {
  const name = place.at(-1)!;
  let group: Group | undefined = settings;
  for (const step of place.slice(0, -1)) group = group?.[step] as Group | undefined;
  const found = group?.[name];
  if (typeof found === "object" && found !== null && Object.keys(found).length === 0) delete group![name];
}

/** Settings that Claude Code itself wouldn't understand could be damaged by a change. */
function checkShape(settings: Settings): void {
  const isGroup = (value: unknown) => value === undefined || (typeof value === "object" && value !== null && !Array.isArray(value));
  const isList = (value: unknown) => value === undefined || Array.isArray(value);
  const { permissions, sandbox } = settings;
  const isFine =
    isGroup(settings) && isGroup(permissions) && isList(permissions?.deny) &&
    isGroup(sandbox) && isGroup(sandbox?.credentials) && isList(sandbox?.credentials?.files);
  if (!isFine) throw new Error("\"permissions\" or \"sandbox\" isn't what setup expected.");
}
