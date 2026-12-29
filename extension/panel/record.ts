// The Record screen: what the agent asked for, and exactly what it was sent.
import { asClaim, quoted } from "../worker/pass-terms.ts";
import { answerText } from "../worker/receipt.ts";
import type { RecordEntry } from "../worker/record.ts";
import { ask } from "./ask.ts";
import { element } from "./element.ts";

const list = document.querySelector<HTMLElement>("#record")!;
const rows = new Map<number, HTMLElement>(); // by the entry's time, so an opened row stays open

export async function loadRecord(): Promise<RecordEntry[]> {
  const entries = (await ask({ do: "record" })).record!;
  for (const time of rows.keys()) if (!entries.some((entry) => entry.time === time)) rows.delete(time);
  for (const entry of entries) if (!rows.has(entry.time)) rows.set(entry.time, row(entry));
  list.replaceChildren(...[...rows.values()].reverse()); // newest first
  return entries;
}

export function clearRecord(): void {
  rows.clear();
  list.replaceChildren();
}

function row(entry: RecordEntry): HTMLElement {
  const { asked = [], login, unasked, button } = entry;
  const tried = entry.outcome === "invalid_form"; // the browser didn't send it, but the page's script may have
  const facts = [
    login && `used ${login}`,
    unasked && `${tried ? "tried to send" : "sent"} a ${unasked} without asking: ${quoted(asClaim(button ?? ""))}`,
    ...asked.map(answerText),
  ];
  const about = [entry.site, ...facts].filter((text) => typeof text === "string" && text !== "") as string[];
  const outcome = element("span", entry.outcome);
  outcome.className = entry.outcome === "ok" ? "outcome" : "outcome problem";
  const head = element("div", "", element("strong", entry.tool), document.createTextNode(" "), outcome);
  const summary = element("summary", "", element("time", new Date(entry.time).toLocaleTimeString()), head, ...about.map((text) => element("p", text)));

  const sent = element("pre");
  const details = element("details", "", summary, sent);
  // Written only when opened, because a page can be long.
  details.addEventListener("toggle", () => (sent.textContent = JSON.stringify(entry.sent, null, 2)), { once: true });

  return element("li", "", details);
}
