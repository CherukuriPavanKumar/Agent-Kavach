// The most important test: the password must be nowhere in what leaves the extension, or in any memory or file.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { codeAt, parseCodeKey, periodAt } from "../../extension/worker/totp.ts";
import { ExtensionLink } from "../../server/link.ts";
import type { ToolRequest } from "../../shared/messages.ts";
import { approvalPages, approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, fill } = shared;

const EMAIL = "priya.sharma@example.com";
const PASSWORD = "S3cret!pass-word";
const CODE_KEY = "JBSWY3DPEHPK3PXP";
/** The agent's own words, after it has read a private page. */
const PRIVATE = "Parcel 58213 is late";
const login = { Email: "{{vault:shop.username}}", Password: "{{vault:shop.password}}" };

/** Kavach asks before anything goes from the private site to another one. */
async function answer(name: "Yes" | "No") {
  await press(await approvalWindow(shared.kavach), name);
  await expect.poll(() => approvalPages(shared.kavach).length).toBe(0);
}

/** Everything in Kavach's memory, and what it saved on disk. */
async function storage() {
  const panel = await shared.kavach.openPanel();
  const saved = await panel.evaluate(async () => ({
    session: JSON.stringify(await chrome.storage.session.get()),
    local: JSON.stringify(await chrome.storage.local.get()),
  }));
  await panel.close();
  return saved;
}

test("the password is nowhere to be found", async () => {
  test.setTimeout(60_000);
  const { home, otherSite } = shared.site;
  await shared.kavach.ask({ do: "save_login", login: { name: "shop", sites: [home], username: EMAIL, password: PASSWORD, code: CODE_KEY } });
  const key = parseCodeKey(CODE_KEY)!;
  const firstPeriod = periodAt(key, Date.now()) - 1;

  await open("/login");
  await fill(login);
  await read();
  await click("Sign in");
  await read();
  expect(shared.site.logins()).toEqual([{ email: EMAIL, password: PASSWORD }]); // it really was used

  await open("/login-shown");
  await fill(login);
  await click("Show password");
  await read();
  await open("/login-repeats");
  await fill(login);
  await read();
  await open("/code-repeats");
  await fill({ "Verification code": "{{vault:shop.code}}" });
  await read();
  const visit = open(`${otherSite}/login`);
  await answer("Yes");
  await visit;
  await fill(login);
  const typed = fill({ Email: PRIVATE });
  await answer("No");
  expect(await typed).toMatchObject({ code: "declined" });
  await open("/comments");
  await fill({ Comment: login.Password });
  await open(`/account?password=${encodeURIComponent(PASSWORD)}#${encodeURIComponent(PASSWORD)}`);
  await open(`/${encodeURIComponent(PASSWORD)}`); // a page that isn't there, so only its address has it

  const collected: Record<string, string> = {
    stdout: shared.agent.rawOutput(),
    stderr: shared.agent.stderr(),
    ...(await storage()),
  };
  await shared.agent.close();

  // Once more, to see what the server itself receives before it passes anything on.
  collected.link = "";
  const link = new ExtensionLink({ port: shared.kavach.port, onRawMessage: (data) => (collected.link += data) });
  const ask = (request: ToolRequest) => link.send(request, new AbortController().signal);
  try {
    await shared.kavach.ask({ do: "opened" });
    await ask({ tool: "open_page", address: `${home}/login-repeats` });
    await ask({ tool: "read_page" });
    const fields = [{ id: 1, value: login.Email }, { id: 2, value: login.Password }];
    expect(await ask({ tool: "fill", fields })).toMatchObject({ ok: true });
    await ask({ tool: "read_page" });
    expect(await ask({ tool: "click", id: 3 })).toMatchObject({ ok: true });
    await ask({ tool: "read_page" });
  } finally {
    await link.close();
  }
  for (const file of await readdir(shared.kavach.home)) {
    collected[file] = await readFile(path.join(shared.kavach.home, file), "utf8");
  }

  const periods = Array.from({ length: periodAt(key, Date.now()) + 2 - firstPeriod }, (_, i) => firstPeriod + i);
  const codes = await Promise.all(periods.map((period) => codeAt(key, period)));
  for (const [where, text] of Object.entries(collected)) {
    expect(text, where).not.toContain(CODE_KEY);
    for (const code of codes) expect(text, where).not.toMatch(new RegExp(`(?<![0-9a-zA-Z])${code}(?![0-9a-zA-Z])`));
    expect(text, where).not.toContain(PASSWORD);
    expect(text, where).not.toContain(encodeURIComponent(PASSWORD));
    expect(text, where).not.toContain(PRIVATE);
  }
  expect(collected.stdout).toContain("[PASSWORD]");
  expect(collected.link).toContain("[PASSWORD]");
  for (const where of ["stdout", "stderr", "link", "local"]) expect(collected[where], where).not.toContain(EMAIL);
  expect(collected.stdout!.length).toBeGreaterThan(1000); // proves that something was collected
});
