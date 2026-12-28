// The current pass: starts it, adds to it and ends it. What a pass allows is in pass-rules.ts.
import type { PassTerms } from "../../shared/messages.ts";
import { createQueue } from "./in-turn.ts";
import type { Extra, Pass } from "./pass-rules.ts";
import type { AgentSession } from "./session.ts";
import type { Store } from "./store.ts";

export type PassKeeper = ReturnType<typeof createPassKeeper>;

const PASS = "pass"; // in session storage, so a lock and a browser restart end it

type Parts = {
  session: Store;
  agent: AgentSession;
  now: () => number;
  setAlarm: (when: number | null) => Promise<void>; // to call current() at that time, or no longer
};

export function createPassKeeper({ session, agent, now, setAlarm }: Parts) {
  let ending = new AbortController(); // aborted when the current pass ends
  const inTurn = createQueue(); // so that adding to a pass can't bring back one that you have just stopped

  async function saved(): Promise<Pass | undefined> {
    return (await session.get(PASS)) as Pass | undefined;
  }

  /** The pass, or null. Ends it if its time is up. */
  async function current(): Promise<Pass | null> {
    const pass = await saved();
    if (!pass) return null;
    if (now() < pass.ends && pass.session === (await agent.id())) return pass;
    await end();
    return null;
  }

  /** Whether the agent has to stop: it had a pass, that has ended, and you haven't let it go on without one. */
  async function isStopped(): Promise<boolean> {
    return !(await current()) && (await agent.had("hadPass"));
  }

  function begin(goal: string, terms: PassTerms): Promise<Pass> {
    return inTurn(async () => {
      const started = now();
      const pass: Pass = {
        ...terms, id: crypto.randomUUID(), session: (await agent.id()) ?? "", goal, started, ends: started + terms.minutes * 60_000,
        startSites: terms.sites,
      };
      await agent.note("hadPass", true); // first, so that the agent is stopped if the worker is
      await session.set(PASS, pass);
      await setAlarm(pass.ends);
      return pass;
    });
  }

  /** Only you can allow this. Gives null if the pass has ended. */
  function add({ sites = [], logins = [], details = [] }: Extra): Promise<Pass | null> {
    return inTurn(async () => {
      const pass = await saved();
      if (!pass || now() >= pass.ends) return null;
      const both = (old: string[], more: string[]) => [...new Set([...old, ...more])];
      const wider = {
        ...pass, sites: both(pass.sites, sites), logins: both(pass.logins, logins), details: both(pass.details, details),
      };
      await session.set(PASS, wider);
      return wider;
    });
  }

  function end(): Promise<void> {
    return inTurn(async () => {
      if (!(await saved())) return;
      await session.remove(PASS);
      ending.abort();
      ending = new AbortController();
      await setAlarm(null);
    });
  }

  /** You let the agent go on under the rules for no pass. */
  function continueWithout(): Promise<void> {
    return inTurn(async () => {
      if (!(await saved())) await agent.note("hadPass", false); // a new pass may have begun just before you pressed it
    });
  }

  /** Aborted when the pass ends, so that whatever is under way can stop. */
  function untilEnd(): AbortSignal {
    return ending.signal;
  }

  return { current, isStopped, begin, add, end, continueWithout, untilEnd };
}
