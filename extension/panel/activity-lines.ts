// Turns one entry of the record into short lines for the Now tab. They say only what Kavach knows, so never why something was done.
import { asClaim, quoted } from "../worker/pass-terms.ts";
import { answerText, blockedWords } from "../worker/receipt.ts";
import type { RecordEntry } from "../worker/record.ts";

export function activityLines({ tool, outcome, button = "", typed = [], asked = [], unasked, reached = [] }: RecordEntry): string[] {
  const label = quoted(asClaim(button)); // the words of a website
  // A login is only ever typed on its own site, but a detail can go to any site in the pass.
  const lines = [...new Set(typed.map((one) => ("login" in one ? `Typed login “${one.login}”, hidden from the agent` : `Typed [${one.label}] on ${one.site}`)))];
  for (const { kind, answer } of asked) {
    if (kind === "pass") continue; // the card is about that
    lines.push(`${kind === "click" ? label : askedAbout[kind]}: ${answerText({ kind, answer })}`);
  }
  if (outcome === "stopped_midway") return [...lines, `Stopped partway, so it may have happened${button ? `: ${label}` : ""}`];
  if (unasked) lines.push(`${outcome === "invalid_form" ? "Tried to send" : "Sent"} a ${unasked}: ${label}`);
  if (tool === "open_page" && outcome === "ok") lines.push(...reached.slice(-1).map((site) => `Opened ${site}`));
  const isAnswered = outcome === "declined" || outcome === "no_answer"; // your answer is there already
  if (outcome !== "ok" && !isAnswered && blockedWords[outcome]) lines.push(`Blocked: ${blockedWords[outcome]}`);
  return lines;
}

const askedAbout = { widen: "Adding to the pass", details: "Typing your details", border: "Text to another site", turn: "Taking over yourself" };
