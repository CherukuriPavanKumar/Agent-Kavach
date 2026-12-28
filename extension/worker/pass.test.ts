import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryStore } from "./memory-store.ts";
import { createPassKeeper } from "./pass.ts";
import type { PassTerms } from "../../shared/messages.ts";
import { createAgentSession } from "./session.ts";

const MINUTE = 60_000;
const terms: PassTerms = {
  sites: ["https://shop.example"], logins: ["shop"], details: ["MY_NAME"], flows: [], forms: true, messages: false, minutes: 30,
};

/** A pass keeper with stores in memory, a clock the test controls, and an agent that has connected. */
async function start() {
  const local = memoryStore();
  const clock = { time: 1_000_000 };
  const alarms: (number | null)[] = [];
  const open = (session = memoryStore()) => {
    const agent = createAgentSession({ local, session });
    const pass = createPassKeeper({ local, session, agent, now: () => clock.time, setAlarm: async (when) => void alarms.push(when) });
    return { session, pass, arrive: (id: string) => agent.arrive(id, pass.end) };
  };
  const first = open();
  await first.arrive("a");
  return { ...first, local, clock, alarms, open };
}

test("a pass lasts exactly as long as you allowed", async () => {
  const { pass, clock, alarms } = await start();
  assert.equal(await pass.current(), null);
  assert.equal(await pass.isStopped(), false);
  const begun = await pass.begin("Buy a kettle", terms);
  assert.deepEqual(await pass.current(), begun);
  assert.deepEqual({ ...begun, id: "" }, {
    ...terms, id: "", session: "a", goal: "Buy a kettle", started: 1_000_000, ends: 1_000_000 + 30 * MINUTE, startSites: terms.sites, withheld: [],
  });
  assert.deepEqual(alarms, [begun.ends]);

  const signal = pass.untilEnd();
  clock.time = begun.ends - 1;
  assert.ok(await pass.current());
  assert.equal(signal.aborted, false);
  clock.time = begun.ends;
  assert.equal(await pass.current(), null);
  assert.equal(signal.aborted, true);
  assert.equal(await pass.isStopped(), true);
  assert.deepEqual(alarms, [begun.ends, null]);
});

test("stopping it, a lock and a browser restart leave the agent stopped", async () => {
  const stopped = await start();
  await stopped.pass.begin("x", terms);
  await stopped.pass.end();
  assert.equal(await stopped.pass.isStopped(), true);

  const locked = await start();
  await locked.pass.begin("x", terms);
  await locked.session.remove("pass"); // what a lock does
  assert.equal(await locked.pass.isStopped(), true);

  const restarted = await start();
  await restarted.pass.begin("x", terms);
  const after = restarted.open();
  await after.arrive("a");
  assert.equal(await after.pass.current(), null);
  assert.equal(await after.pass.isStopped(), true);
});

test("only you, a new pass or a new agent session let the agent go on", async () => {
  const { pass, arrive } = await start();
  await pass.begin("x", terms);
  await pass.end();
  await pass.continueWithout();
  assert.equal(await pass.isStopped(), false);

  await pass.begin("x", terms);
  await pass.end();
  await pass.begin("y", terms);
  assert.equal(await pass.isStopped(), false);

  const signal = pass.untilEnd();
  await arrive("b"); // while the pass is still going
  assert.equal(await pass.current(), null);
  assert.equal(signal.aborted, true);
  assert.equal(await pass.isStopped(), false);
});

test("after \"Stop now\" every agent session is stopped, also a new one after a browser restart", async () => {
  const { pass, arrive, open, local } = await start();
  const signal = pass.untilEnd();
  await pass.begin("x", terms);
  await pass.stop();
  assert.equal(signal.aborted, true);
  assert.equal(await pass.current(), null);
  await arrive("b");
  assert.equal(await pass.isStopped(), true);
  assert.doesNotMatch(local.text(), /shop|MY_NAME/);

  const after = open(); // a new, empty memory
  await after.arrive("c");
  assert.equal(await after.pass.isStopped(), true);

  await after.pass.continueWithout();
  assert.equal(await after.pass.isStopped(), false);
  await after.pass.stop();
  await after.pass.begin("y", terms); // a new pass that you approved
  await after.arrive("d");
  assert.equal(await after.pass.isStopped(), false);
});

test("\"Continue without a pass\" does nothing while there is one", async () => {
  const { pass } = await start();
  await pass.begin("x", terms);
  await pass.continueWithout(); // for example from a panel that still shows the last pass's end
  await pass.end();
  assert.equal(await pass.isStopped(), true);
});

test("a pass counts only for the agent session it was given to", async () => {
  const { session, pass, arrive } = await start();
  await pass.begin("x", terms);
  const old = await session.get("pass");
  await arrive("b");
  await session.set("pass", old); // as if it had been saved a moment too late
  assert.equal(await pass.current(), null);
});

test("you can allow ordinary forms during a pass, and nothing else changes", async () => {
  const { pass } = await start();
  assert.equal(await pass.allowForms(), null); // there is no pass
  const begun = await pass.begin("x", { ...terms, forms: false, messages: false });
  assert.deepEqual(await pass.allowForms(), { ...begun, forms: true });
  assert.deepEqual(await pass.current(), { ...begun, forms: true });
  await pass.end();
  assert.equal(await pass.allowForms(), null); // it can't bring back one that has ended
  assert.equal(await pass.current(), null);
});

test("adding to a pass covers nothing that you chose for the first sites", async () => {
  const { pass } = await start();
  const begun = await pass.begin("x", terms);
  const added = await pass.add({ sites: ["https://maps.example"], details: ["MY_EMAIL"] });
  assert.deepEqual(added, { ...begun, sites: [...terms.sites, "https://maps.example"], details: ["MY_NAME", "MY_EMAIL"] });
  assert.deepEqual(await pass.current(), added);
  // Whatever it is called with, only the lists can grow.
  const all = { sites: [], startSites: ["https://evil.example"], forms: true, messages: true, minutes: 120, ends: 9e15 };
  assert.deepEqual(await pass.add(all), added);
});

test("what you unticked for a site stays out until you allow it there", async () => {
  const { pass } = await start();
  await pass.begin("x", terms);
  const there = { label: "MY_NAME", site: "https://maps.example" };
  assert.deepEqual((await pass.add({ sites: [there.site] }, [there]))!.withheld, [there]);
  assert.deepEqual((await pass.add({ logins: ["bank"], details: ["MY_NAME"] }))!.withheld, [there]);
  assert.deepEqual((await pass.add({ spots: [there] }))!.withheld, []);
});

test("a direction that you allow for the pass ends with it", async () => {
  const { pass } = await start();
  await pass.begin("x", terms);
  const flow = { from: "https://shop.example", to: "https://maps.example" };
  assert.deepEqual((await pass.add({ flows: [flow, flow] }))!.flows, [flow]);
  assert.deepEqual((await pass.add({ flows: [flow] }))!.flows, [flow]);
  await pass.end();
  assert.deepEqual((await pass.begin("y", terms)).flows, []);
});

test("nothing can be added to a pass that has ended", async () => {
  const { pass } = await start();
  await pass.begin("x", terms);
  await pass.end();
  assert.equal(await pass.add({ sites: ["https://maps.example"] }), null);
  assert.equal(await pass.current(), null);
});

test("the end is announced once, and the next pass has its own", async () => {
  const { pass, alarms } = await start();
  await pass.end(); // there is none
  assert.deepEqual(alarms, []);
  await pass.begin("x", terms);
  const first = pass.untilEnd();
  await pass.end();
  await pass.begin("y", terms);
  assert.equal(first.aborted, true);
  assert.equal(pass.untilEnd().aborted, false);
});

test("nothing about a pass is saved on disk, except that there was one", async () => {
  const { pass, local } = await start();
  await pass.begin("Buy a kettle", terms);
  await pass.add({ sites: ["https://maps.example"] });
  assert.equal(local.text(), JSON.stringify([["agentSession", JSON.stringify({ id: "a", hasRead: false, hadPass: true })]]));
});
