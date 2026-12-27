// One browser and one test site for all tests in a file, because starting and pairing take seconds.
// Before each test Kavach starts over: only the pairing is kept, and the agent session is a new one.
import { test } from "@playwright/test";
import { startSite } from "../site/server.ts";
import { startKavach } from "./harness.ts";

type Kavach = Awaited<ReturnType<typeof startKavach>>;
type Shared = {
  kavach: Kavach;
  site: Awaited<ReturnType<typeof startSite>>;
  agent: Awaited<ReturnType<Kavach["startAgent"]>>;
};

/** Call this once in a test file. The parts are filled in when each test starts. */
export function shareKavach(): Shared {
  test.describe.configure({ mode: "default" }); // the tests of this file run in order, in one process
  const shared = {} as Shared;

  test.beforeAll(async () => {
    shared.site = await startSite();
    shared.kavach = await startKavach();
    await shared.kavach.pair();
  });
  test.beforeEach(async () => {
    shared.site.forgetVisits();
    await shared.kavach.startOver();
    await shared.kavach.unlock();
    shared.agent = await shared.kavach.startAgent();
  });
  test.afterEach(async () => {
    await shared.agent?.close();
  });
  test.afterAll(async () => {
    await shared.kavach?.close();
    await shared.site?.close();
  });
  return shared;
}
