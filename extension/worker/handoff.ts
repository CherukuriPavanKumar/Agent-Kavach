// Remembers whether it is your turn: you do something in the Kavach tab yourself, and the agent can do nothing.
// Only you, a lock or a new agent session can end it. What the agent asks for is in hand-over.ts.
import type { AgentSession } from "./session.ts";
import type { Store } from "./store.ts";

export type YourTurn = { id: string; reason: string; started: number }; // the reason is the agent's own words
export type Outcome = "done" | "declined";
export type Handoff = ReturnType<typeof createHandoff>;

const TURN = "yourTurn"; // in session storage, so that it goes on if Chrome stops the worker, and a lock ends it
const OUTCOME = "turnOutcome"; // in session storage too, until the agent has heard it

export function createHandoff({ session, agent, now }: { session: Store; agent: AgentSession; now: () => number }) {
  let ending = new AbortController(); // aborted when your turn ends

  async function current(): Promise<YourTurn | null> {
    return ((await session.get(TURN)) as YourTurn | undefined) ?? null;
  }

  async function begin(reason: string): Promise<YourTurn> {
    const turn = { id: crypto.randomUUID(), reason, started: now() };
    await session.set(TURN, turn);
    return turn;
  }

  /** You pressed "Done", or refused. After a refusal the agent can't ask again until you let it. */
  async function end(outcome: Outcome): Promise<void> {
    if (!(await current())) return;
    if (outcome === "declined") await agent.note("refusedTurn", true);
    await session.set(OUTCOME, outcome);
    await stop();
  }

  /** How your last turn ended, if the agent hasn't heard it yet. */
  async function takeOutcome(): Promise<Outcome | null> {
    const outcome = (await session.get(OUTCOME)) as Outcome | undefined;
    if (outcome) await session.remove(OUTCOME);
    return outcome ?? null;
  }

  /** For a new agent session. */
  async function forget(): Promise<void> {
    await session.remove(OUTCOME);
    await stop();
  }

  async function stop(): Promise<void> {
    await session.remove(TURN);
    ending.abort();
    ending = new AbortController();
  }

  return {
    current, begin, end, takeOutcome, forget,
    untilEnd: () => ending.signal,
    isRefused: () => agent.had("refusedTurn"),
    allowAgain: () => agent.note("refusedTurn", false),
  };
}
