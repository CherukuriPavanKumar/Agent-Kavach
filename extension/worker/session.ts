// What Kavach remembers for as long as one agent session lasts, also through a lock and a browser restart.
// An agent session starts when the agent starts Kavach's server, and ends when that server stops.
import type { Store } from "./store.ts";
import { SESSION_ID } from "./vault.ts";

/** On disk. Never put a site, a label or anything the agent wrote in here. */
type Saved = { id: string; hasRead: boolean; hadPass: boolean; refusedTurn?: boolean };
type Fact = "hasRead" | "hadPass" | "refusedTurn";
export type Arrival = "new" | "same" | "same_but_memory_lost";
export type AgentSession = ReturnType<typeof createAgentSession>;

const SAVED = "agentSession"; // in local storage

export function createAgentSession({ local, session }: { local: Store; session: Store }) {
  async function saved(): Promise<Saved | undefined> {
    return (await local.get(SAVED)) as Saved | undefined;
  }

  /** The agent session we speak to now, or null before the first one has connected. */
  async function id(): Promise<string | null> {
    return ((await session.get(SESSION_ID)) as string | undefined) ?? null;
  }

  /** Call this when a server has connected. A new session gets nothing from the last one: that is forgotten first. */
  async function arrive(newId: string, forgetLast: () => Promise<void>): Promise<Arrival> {
    const isKnown = (await saved())?.id === newId;
    if (isKnown && (await id()) === newId) return "same";
    if (!isKnown) {
      await forgetLast();
      await local.set(SAVED, { id: newId, hasRead: false, hadPass: false } satisfies Saved);
    }
    await session.set(SESSION_ID, newId);
    return isKnown ? "same_but_memory_lost" : "new";
  }

  async function note(fact: Fact, value: boolean): Promise<void> {
    const now = await saved();
    if (now) await local.set(SAVED, { ...now, [fact]: value });
  }

  async function had(fact: Fact): Promise<boolean> {
    return (await saved())?.[fact] ?? false;
  }

  /** Whether any agent has ever connected. */
  async function hasMet(): Promise<boolean> {
    return (await saved()) !== undefined;
  }

  return { id, arrive, note, had, hasMet };
}
