// The current pass: starts it, adds to it and ends it. What a pass allows is in pass-rules.ts.
import type { PassTerms } from "../../shared/messages.ts";
import { createQueue } from "./in-turn.ts";
import { isSameSpot, type Extra, type Pass, type Spot } from "./pass-rules.ts";
import { uniqueFlows } from "./pass-terms.ts";
import type { AgentSession } from "./session.ts";
import type { Store } from "./store.ts";

/** Why a pass ended. After a lock there is no receipt, so that isn't one of these. */
export type EndedBy = "time" | "you" | "new_session" | "full";
export type EndedPass = Pass & { ended: number; endedBy: EndedBy };
export type PassKeeper = ReturnType<typeof createPassKeeper>;

const PASS = "pass"; // in session storage, so a lock and a browser restart end it
const ENDED = "endedPass"; // in session storage too: the last one, for its receipt
const STOPPED = "stoppedByYou"; // in local storage, because it counts for every agent session, until you decide otherwise

type Parts = {
  local: Store;
  session: Store;
  agent: AgentSession;
  now: () => number;
  setAlarm: (when: number | null) => Promise<void>; // to call current() at that time, or no longer
};

export function createPassKeeper({ local, session, agent, now, setAlarm }: Parts) {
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
    await end(now() < pass.ends ? "new_session" : "time");
    return null;
  }

  /** Whether the agent has to stop: its pass has ended, or you stopped one before, and you haven't let it go on since. */
  async function isStopped(): Promise<boolean> {
    return !(await current()) && ((await agent.had("hadPass")) || (await local.get(STOPPED)) === true);
  }

  function begin(goal: string, terms: PassTerms): Promise<Pass> {
    return inTurn(async () => {
      const started = now();
      const pass: Pass = {
        ...terms, id: crypto.randomUUID(), session: (await agent.id()) ?? "", goal, started, ends: started + terms.minutes * 60_000,
        startSites: terms.sites, withheld: [],
      };
      await agent.note("hadPass", true); // first, so that the agent is stopped if the worker is
      await session.set(PASS, pass);
      await session.remove(ENDED);
      await local.remove(STOPPED);
      await setAlarm(pass.ends);
      return pass;
    });
  }

  /** Only you can allow this. "unticked" is what you took out of it. Gives null if the pass has ended. */
  function add({ sites = [], logins = [], details = [], spots = [], flows = [] }: Extra, unticked: Spot[] = []): Promise<Pass | null> {
    return change((pass) => {
      const both = (old: string[], more: string[]) => [...new Set([...old, ...more])];
      return {
        ...pass, sites: both(pass.sites, sites), logins: both(pass.logins, logins), details: both(pass.details, details),
        flows: uniqueFlows([...pass.flows, ...flows]),
        withheld: [...pass.withheld.filter((one) => !spots.some((spot) => isSameSpot(spot, one))), ...unticked],
      };
    });
  }

  /** Only your own button does this, at a question about an ordinary form. The agent can't ask for it. Gives null if the pass has ended. */
  function allowForms(): Promise<Pass | null> {
    return change((pass) => ({ ...pass, forms: true }));
  }

  function change(work: (pass: Pass) => Pass): Promise<Pass | null> {
    return inTurn(async () => {
      const pass = await saved();
      if (!pass || now() >= pass.ends) return null;
      const changed = work(pass);
      await session.set(PASS, changed);
      return changed;
    });
  }

  /** Without a reason, nothing is kept for a receipt. */
  function end(by?: EndedBy): Promise<void> {
    return inTurn(() => endNow(by));
  }

  /** The pass that ended last, until a new one begins. */
  async function lastEnded(): Promise<EndedPass | null> {
    return ((await session.get(ENDED)) as EndedPass | undefined) ?? null;
  }

  function forgetEnded(): Promise<void> {
    return inTurn(() => session.remove(ENDED));
  }

  /** "Stop now". New agent sessions are stopped too, because an agent could simply start one. */
  function stop(): Promise<void> {
    return inTurn(async () => {
      await local.set(STOPPED, true); // first, so that nothing can slip in between
      await endNow("you");
    });
  }

  async function endNow(by?: EndedBy): Promise<void> {
    const pass = await saved();
    if (!pass) return;
    if (by) await session.set(ENDED, { ...pass, ended: now(), endedBy: by } satisfies EndedPass);
    await session.remove(PASS);
    ending.abort();
    ending = new AbortController();
    await setAlarm(null);
  }

  /** You let the agent go on under the rules for no pass. */
  function continueWithout(): Promise<void> {
    return inTurn(async () => {
      if (await saved()) return; // a new pass may have begun just before you pressed it
      await agent.note("hadPass", false);
      await local.remove(STOPPED);
    });
  }

  /** Aborted when the pass ends, so that whatever is under way can stop. */
  function untilEnd(): AbortSignal {
    return ending.signal;
  }

  return { current, isStopped, begin, add, allowForms, end, stop, continueWithout, untilEnd, lastEnded, forgetEnded };
}
