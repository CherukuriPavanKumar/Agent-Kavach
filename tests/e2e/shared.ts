// One browser and one test site for all tests in a file, because starting and pairing take seconds.
// Before each test Kavach starts over: only the pairing is kept, and the agent session is a new one.
import { expect, test, type Page as BrowserPage } from "@playwright/test";
import type { Page, ToolResult } from "../../shared/messages.ts";
import { startSite } from "../site/server.ts";
import { startKavach } from "./harness.ts";

type Kavach = Awaited<ReturnType<typeof startKavach>>;
type Shared = {
  kavach: Kavach;
  site: Awaited<ReturnType<typeof startSite>>;
  agent: Awaited<ReturnType<Kavach["startAgent"]>>;
  /** Reads the page, or one part or section of it, as the agent does. */
  read(wanted?: number | { part?: number; section?: number }): Promise<Page>;
  /** Opens a page of the test site, or a full address, then reads it. */
  open(path: string): Promise<Page>;
  /** Fills fields by their labels, on the page read last. */
  fill(values: Record<string, string | boolean>): Promise<ToolResult>;
  /** What is typed into an element of the page now, and nothing hidden from the test. */
  valueOf(selector: string): Promise<string>;
  /** Clicks the item with this label. It must be on the page read last. */
  click(label: string, signal?: AbortSignal): Promise<ToolResult>;
  /** Presses Enter in the field with this label. */
  enter(label: string): Promise<ToolResult>;
  /**
   * Asks for a pass as the agent does, and approves it as you do. "change" edits it first, in Kavach's window.
   * If the agent asks for forms, you say no to that part, unless "forms" is "without asking".
   */
  givePass(wanted: object, change?: ((window: BrowserPage) => Promise<unknown>) | null, forms?: "without asking"): Promise<ToolResult>;
};

/** Call this once in a test file. The parts are filled in when each test starts. */
export function shareKavach(): Shared {
  test.describe.configure({ mode: "default" }); // the tests of this file run in order, in one process
  let latest: Page; // the page read last
  const shared = {
    async read(wanted = {}) {
      const result = await shared.agent.call("read_page", typeof wanted === "number" ? { part: wanted } : wanted);
      if (!result.ok || result.tool !== "read_page") throw new Error(JSON.stringify(result));
      return (latest = result.page);
    },
    async open(path) {
      expect(await shared.agent.call("open_page", { address: new URL(path, shared.site.home).href })).toMatchObject({ ok: true });
      return shared.read();
    },
    fill(values) {
      const fields = Object.entries(values).map(([label, value]) => ({ id: idOf(latest, label), value }));
      return shared.agent.call("fill", { fields });
    },
    valueOf(selector) {
      const tab = shared.kavach.context.pages().findLast((page) => page.url().startsWith("http"))!;
      return tab.locator(selector).first().inputValue();
    },
    click: (label, signal) => shared.agent.call("click", { id: idOf(latest, label) }, signal),
    enter: (label) => shared.agent.call("press_enter", { id: idOf(latest, label) }),
    async givePass(wanted, change, forms) {
      const result = shared.agent.call("request_pass", { goal: "Buy the blue kettle", sites: [shared.site.home], ...wanted });
      const window = await approvalWindow(shared.kavach);
      if (change) {
        await openEdit(window);
        await change(window);
      }
      await press(window, !("forms" in wanted && wanted.forms) ? "Approve" : forms ? APPROVE_FORMS : APPROVE_BUT_ASK);
      return result;
    },
  } as Shared;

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

/** The number of the item with exactly this label. */
export function idOf(page: Page, label: string): number {
  const found = page.items.flatMap((item) => ("id" in item && item.label === label ? [item.id] : []));
  if (found.length !== 1) throw new Error(`Found ${found.length} items called "${label}"`);
  return found[0]!;
}

/** The small Kavach window that opens when the panel is closed. */
export async function approvalWindow(kavach: Kavach): Promise<BrowserPage> {
  await expect.poll(() => approvalPages(kavach).length).toBe(1);
  return approvalPages(kavach)[0]!;
}

export const APPROVE_FORMS = "Approve Don't ask about ordinary forms";
export const APPROVE_BUT_ASK = "Approve Ask me before every form";
export const NO_MORE_FORMS = "Don't ask again for ordinary forms in this pass";

/** Presses a button in that window. It closes at once, sometimes before the click is reported as done. */
export async function press(window: BrowserPage, name: "Yes" | "No" | "Approve" | "Refuse" | "Allow for this pass" | typeof APPROVE_FORMS | typeof APPROVE_BUT_ASK | typeof NO_MORE_FORMS): Promise<void> {
  await window.getByRole("button", name === "Yes" ? { name } : { name, exact: true }).click().catch((error) => {
    if (!window.isClosed()) throw error;
  });
}

/** Shows the part of a pass request where you change it. */
export async function openEdit(page: BrowserPage): Promise<void> {
  await page.locator("#question").getByRole("button", { name: "Edit" }).click();
}

/** Opens one of the panel's tabs, or its Settings page. */
export async function openTab(panel: BrowserPage, name: "Now" | "Vault" | "Record" | "Settings"): Promise<void> {
  if (name !== "Settings") return panel.locator("#tabs").getByRole("button", { name }).click();
  const direct = panel.locator("#to-settings");
  if (!(await direct.isVisible())) await openTab(panel, "Vault");
  await panel.locator("button[data-view=settings]").filter({ visible: true }).click();
}

export function approvalPages(kavach: Kavach): BrowserPage[] {
  return kavach.context.pages().filter((page) => page.url().endsWith("/approval.html"));
}
