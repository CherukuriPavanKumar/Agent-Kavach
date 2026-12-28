// Asks you before text of the agent goes to another site than the ones it may be from.
import type { Flow } from "../../shared/messages.ts";
import type { RefusalCode } from "../../shared/refusals.ts";
import {
  ELSEWHERE, findCrossing, MAX_COMPARED, movingAddress, notAllowed, readableAddress, repeats, shownText, sitesIn, type Moving,
} from "./border-rules.ts";
import { uniqueFlows } from "./pass-terms.ts";
import { addToPass, ask, type Turn } from "./turn.ts";

/** Something the agent wrote: how you get to see it, how it is compared, and every site it would go to. */
export type Sending = { shown: string[]; moving: Moving; to: string[] };

/** An address the agent wants to open. */
export function sendingAddress(address: string): Sending {
  const shown = [...new Set([address, readableAddress(address)])]; // the second one if it is written differently
  return { shown, moving: movingAddress(address), to: sitesIn(address) };
}

/** A page can make a link of what the agent typed or opened. Then clicking it sends that text on, away from the site it is on. */
export async function askAboutLink(link: string, on: string, turn: Turn): Promise<RefusalCode | null> {
  if (!repeats(link, await turn.border.written())) return null;
  const { to, ...rest } = sendingAddress(link);
  return askAtBorder([{ ...rest, to: to.filter((site) => site !== on) }], turn, true);
}

/** One question for all of them together. Gives null if nothing needs one, or you said yes. */
export async function askAtBorder(sendings: Sending[], turn: Turn, isLink = false): Promise<RefusalCode | null> {
  if (sendings.length === 0) return null;
  const isLong = sendings.reduce((size, { shown }) => size + shown[0]!.length, 0) > MAX_COMPARED;
  const sources = (await turn.border.sources()).map((source) => (isLong ? { ...source, text: null } : source));
  const pass = await turn.pass.current();
  const found = sendings.flatMap(({ shown, moving, to }) => to.flatMap((site) => {
    const crossing = findCrossing(moving, site, sources);
    const left = crossing && notAllowed(crossing, site, pass?.flows ?? []);
    return left ? [{ shown, site, ...left }] : [];
  }));
  if (found.length === 0) return null;

  const all = (pick: (one: (typeof found)[number]) => string[]) => [...new Set(found.flatMap(pick))];
  const to = all(({ site }) => [site]);
  const problem = await ask({
    kind: "border",
    isLink,
    texts: all(({ shown }) => shown).map(shownText),
    to,
    crossing: { copiedFrom: all(({ copiedFrom }) => copiedFrom), maybeFrom: all(({ maybeFrom }) => maybeFrom) },
    canAllow: pass !== null && !to.includes("null") && !to.includes(ELSEWHERE), // neither is one site
  }, turn);
  if (problem || turn.asked.at(-1)?.answer !== "yes_for_pass") return problem;
  const flows: Flow[] = found.flatMap(({ site, copiedFrom, maybeFrom }) => [...copiedFrom, ...maybeFrom].map((from) => ({ from, to: site })));
  return addToPass({ flows: uniqueFlows(flows) }, [], turn);
}
