// The Record screen: what the agent asked for, and exactly what it was sent.
import type { RecordEntry } from "../worker/record.ts";
import { ask } from "./ask.ts";

const list = document.querySelector<HTMLElement>("#record")!;
const rows = new Map<number, HTMLElement>(); // by the entry's time, so an opened row stays open

const answerWords = { yes: "you said yes", yes_for_pass: "you allowed it for the pass", no: "you said no", no_answer: "you didn't answer" };

export async function loadRecord(): Promise<void> {
  const entries = (await ask({ do: "record" })).record!;
  for (const time of rows.keys()) if (!entries.some((entry) => entry.time === time)) rows.delete(time);
  for (const entry of entries) if (!rows.has(entry.time)) rows.set(entry.time, row(entry));
  list.replaceChildren(...[...rows.values()].reverse()); // newest first
}

export function clearRecord(): void {
  rows.clear();
  list.replaceChildren();
}

function row(entry: RecordEntry): HTMLElement {
  const summary = document.createElement("summary");
  const time = new Date(entry.time).toLocaleTimeString();
  const { asked = [], login, unasked, button } = entry;
  const tried = entry.outcome === "invalid_form"; // the browser didn't send it, but the page's script may have
  const facts = [
    login && `used ${login}`,
    unasked && `${tried ? "tried to send" : "sent"} a ${unasked} without asking: “${button}”`,
    ...asked.map(({ answer }) => answerWords[answer]),
  ];
  summary.textContent = [time, entry.tool, entry.site, ...facts, entry.outcome].filter(Boolean).join(" · ");

  const sent = document.createElement("pre");
  const details = document.createElement("details");
  details.append(summary, sent);
  // Written only when opened, because a page can be long.
  details.addEventListener("toggle", () => (sent.textContent = JSON.stringify(entry.sent, null, 2)), { once: true });

  const item = document.createElement("li");
  item.append(details);
  return item;
}
