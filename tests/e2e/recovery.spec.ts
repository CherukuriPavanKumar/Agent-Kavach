// Chrome may stop the extension's worker at any moment. Nothing may be lost, and nothing done twice.
import { test, expect } from "@playwright/test";
import { refuse } from "../../shared/refusals.ts";
import { approvalPages, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill } = shared;
const login = { Email: "{{vault:shop.username}}", Password: "{{vault:shop.password}}" };
const clicked = { ok: true, tool: "click", changed: true };

test.beforeEach(async () => {
  test.setTimeout(120_000); // Kavach's alarm starts the worker again, which takes up to 30 seconds
  const { home: site } = shared.site;
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [site], username: "priya@example.com", password: "S3cret!pass" } });
  await open("/login");
  expect(await fill(login)).toMatchObject({ ok: true });
});

test("the worker stops between filling and signing in", async () => {
  await shared.kavach.stopWorker();
  let result = await click("Sign in");
  if (!result.ok) {
    expect(result).toEqual(refuse("interrupted"));
    expect(shared.site.logins().length).toBeLessThanOrEqual(1);
    result = await click("Sign in"); // the agent's own decision, never Kavach's
  }
  expect(result).toEqual(clicked);
  expect(approvalPages(shared.kavach)).toEqual([]); // it still knows that it filled this form
  expect((await shared.kavach.ask({ do: "status" })).vault).toBe("unlocked");
  expect(shared.site.logins()).toHaveLength(1);
});

test("the worker stops right after signing in", async () => {
  expect(await click("Sign in")).toEqual(clicked);
  await shared.kavach.stopWorker();
  const result = await shared.agent.call("read_page");
  if (!result.ok) expect(result).toEqual(refuse("interrupted"));
  expect((await read()).address).toBe(`${shared.site.home}/account?session=[HIDDEN]`);
  expect((await shared.kavach.ask({ do: "status" })).vault).toBe("unlocked");
  expect(shared.site.logins()).toHaveLength(1);
});

test("the worker stops while it is signing in", async () => {
  const result = click("Sign in");
  await expect.poll(() => shared.site.logins().length).toBe(1);
  await shared.kavach.stopWorker();
  expect([clicked, refuse("interrupted")]).toContainEqual(await result);
  expect((await read()).address).toBe(`${shared.site.home}/account?session=[HIDDEN]`);
  expect(shared.site.logins()).toHaveLength(1); // not sent a second time
});
