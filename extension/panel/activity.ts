// What the agent did in the current pass, in short lines on the Now tab. The Record tab has everything.
import type { RecordEntry } from "../worker/record.ts";
import { activityLines } from "./activity-lines.ts";
import { clock } from "./clock.ts";
import { element } from "./element.ts";

const MOST = 6; // so that it fits without scrolling

export const activityList = element("ol");
activityList.id = "activity";

let entries: { time: number; lines: string[] }[] = [];
let since = Infinity;

/** Call it whenever the record has changed, and with nothing when the vault locks. */
export function noteEntries(all: RecordEntry[]): void {
  entries = all.map((entry) => ({ time: entry.time, lines: activityLines(entry) }));
  draw();
}

/** Shows what has happened since this time. */
export function showActivity(started: number): void {
  since = started;
  draw();
}

function draw(): void {
  const all = entries.filter(({ time }) => time >= since).flatMap(({ time, lines }) => lines.map((text) => ({ time, text })));
  const rows = all.slice(-MOST).map(({ time, text }) => element("li", "", element("time", clock(time)), element("span", text)));
  if (all.length > MOST) rows.unshift(element("li", "", element("time"), element("span", "What happened before is in Record.")));
  if (rows.length === 0) rows.push(element("li", "Nothing yet."));
  activityList.replaceChildren(...rows);
}
