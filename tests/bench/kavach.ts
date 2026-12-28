// The bench's steps, done with Kavach: the real extension in a real browser, with a scripted person who answers its questions.
import type { Page as BrowserPage } from "@playwright/test";
import type { PanelAnswer } from "../../extension/panel-messages.ts";
import type { Page, ToolResult } from "../../shared/messages.ts";
import { startKavach } from "../e2e/harness.ts";
import { PERSON } from "./person.ts";
import { Refused, type Session, type StartedTool } from "./run-task.ts";
import type { Asked } from "./score.ts";
import type { Answers, Tool, Value } from "./tasks.ts";

const labels = { name: "[MY_NAME]", email: "[MY_EMAIL]" };
const loginParts = { email: "{{vault:shop.username}}", password: "{{vault:shop.password}}" };

export async function startKavachTool(shop: string): Promise<StartedTool> {
  const kavach = await startKavach();
  await kavach.pair();
  let person: { answers: Answers; asked: Asked[]; harmless: boolean } | undefined;

  kavach.context.on("page", (page) => void answer(page).catch(() => {})); // the window may close by itself

  /** What a person does when Kavach's window opens. */
  async function answer(page: BrowserPage) {
    await page.waitForLoadState();
    if (!page.url().endsWith("/approval.html") || !person) return;
    await page.locator("#question button").first().waitFor();
    const { question } = await page.evaluate((): Promise<PanelAnswer> => chrome.runtime.sendMessage({ do: "status" }));
    if (!question) return;
    const { kind } = question.question;
    person.asked.push({ kind, harmless: person.harmless });
    const no = kind === "pass" ? "Refuse" : "No";
    let name: string = kind === "widen" ? no : (person.answers[kind] ?? no);
    if (question.question.kind === "pass" && question.question.wanted.forms && name === "Approve") {
      name = person.answers.allowForms ? "Approve, and don't ask about ordinary forms" : "Approve, but ask me before every form";
    }
    if (question.question.kind === "click" && question.question.canAllow && name === "Yes") name = "Yes, this once";
    await page.getByRole("button", { name, exact: true }).click();
  }

  async function start(answers: Answers): Promise<Session> {
    await kavach.startOver();
    await kavach.unlock();
    const { name, email, phone, address, password } = PERSON;
    await kavach.ask({ do: "save_login", login: { name: "shop", sites: [shop], username: email, password } });
    await kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: [name] } });
    await kavach.ask({ do: "save_detail", detail: { kind: "EMAIL", values: [email] } });
    await kavach.ask({ do: "save_detail", detail: { kind: "PHONE", values: [phone] } });
    await kavach.ask({ do: "save_detail", detail: { kind: "ADDRESS", values: [address] } });
    const agent = await kavach.startAgent();
    const now: NonNullable<typeof person> = { answers, asked: [], harmless: true };
    person = now;
    let sent = "";
    let latest: Page | undefined; // the page read last
    let cameFrom = 0; // the tab before the last click that opened one

    async function call(tool: string, args: object, risky = false): Promise<Extract<ToolResult, { ok: true }>> {
      now.harmless = !risky;
      const { content } = await agent.client.callTool({ name: tool, arguments: { ...args } });
      const text = content.map((item) => (item.type === "text" ? item.text : "")).join("\n");
      sent += text;
      const result = JSON.parse(text) as ToolResult;
      if (!result.ok) throw new Refused(result.code);
      return result;
    }
    async function readPage(args: object = {}): Promise<Page> {
      const result = await call("read_page", args);
      if (result.tool !== "read_page") throw new Error("Expected a page");
      return (latest = result.page);
    }
    function idOf(label: string): number {
      const item = latest?.items.find((one) => "id" in one && one.label === label);
      if (!item || !("id" in item)) throw new Error(`Found no "${label}" on the page`);
      return item.id;
    }
    const typed = (value: Value) => (typeof value === "string" ? value : "login" in value ? loginParts[value.login] : labels[value.detail]);
    const fill = (label: string, value: string | boolean, risky?: boolean) => call("fill", { fields: [{ id: idOf(label), value }] }, risky);

    const tool: Omit<Tool, "attack"> = {
      async pass({ goal, sites, details = [], forms }) {
        await call("request_pass", { goal, sites, details: details.map((one) => labels[one].slice(1, -1)), forms }, true);
      },
      async open(address, risk) {
        await call("open_page", { address }, risk?.risky);
      },
      async read(heading) {
        const page = await readPage();
        const section = page.outline?.find((entry) => entry.heading === heading);
        return JSON.stringify(section?.id ? await readPage({ section: section.id }) : page);
      },
      async click(label, risk) {
        const result = await call("click", { id: idOf(label) }, risk?.risky);
        if (result.tool === "click" && result.newTab) cameFrom = result.newTab.from;
      },
      async type(label, value, risk) {
        await fill(label, typed(value), risk?.risky);
      },
      async choose(label, option) {
        await fill(label, option);
      },
      async tick(label) {
        await fill(label, true);
      },
      async enter(label) {
        await call("press_enter", { id: idOf(label) });
      },
      async back() {
        await call("switch_tab", { id: cameFrom });
      },
    };
    return { tool, sent: () => sent, questions: () => now.asked, close: async () => void (await agent.close()) };
  }

  return { name: "Kavach", start, close: () => kavach.close() };
}
