// The tools that bring the agent to a page: open_page and switch_tab.
import { refuse, type Refusal, type RefusalCode } from "../../shared/refusals.ts";
import { checkAddress } from "./address.ts";
import { isFrontPage, saysMore } from "./border-rules.ts";
import { askAtBorder, sendingAddress } from "./cross.ts";
import { hasFailed } from "./load-problem.ts";
import type { LoadProblem } from "./load-reasons.ts";
import { noteWritten } from "./outgoing.ts";
import type { Done } from "./record.ts";
import { openInKavachTab } from "./tab.ts";
import { kavachTab, usableTabs, useTab } from "./tabs.ts";
import { allow, whyStopped, type Turn } from "./turn.ts";

/** After these, the site has seen the address, although no whole page came. */
const GOT_THE_REQUEST: LoadProblem[] = ["nothing_opened", "cut_off", "too_slow"];

export async function openPage(wanted: string, turn: Turn): Promise<Done> {
  const address = checkAddress(wanted);
  if (!address) return { result: refuse("bad_address"), site: null };
  const site = new URL(address).origin;
  const problem = (await allow({ sites: [site] }, turn)) ?? (await askAboutAddress(address, turn)) ?? (await whyStopped(turn));
  if (problem) return { result: refuse(problem), site };
  await noteWritten(saysMore(address), turn);
  const failed = await openInKavachTab(address);
  if (failed) return { result: await notOpened(failed, turn), site, reached: GOT_THE_REQUEST.includes(failed) ? [site] : undefined };
  const arrived = await arrive("open_page", checkAddress((await kavachTab())?.url ?? "") ?? address, turn); // it may have moved on
  return { ...arrived, reached: [...new Set([site, ...(arrived.reached ?? [])])] };
}

/** The refusal for a page that didn't open. If the tab kept its page, the agent hears which one, unless the pass doesn't cover it. */
export async function notOpened(why: LoadProblem, turn: Turn): Promise<Refusal> {
  const address = (await kavachTab())?.url;
  if (why !== "nothing_opened" || !address || (await hasFailed())) return refuse(why);
  const pass = await turn.pass.current();
  return pass && !pass.sites.includes(new URL(address).origin) ? refuse(why) : { ...refuse(why), stillOn: address };
}

/** Asks you if the address may carry text from another site. */
async function askAboutAddress(address: string, turn: Turn): Promise<RefusalCode | null> {
  const site = new URL(address).origin;
  const pass = await turn.pass.current();
  if (pass?.sites.includes(site) && isFrontPage(address)) return null; // you saw this name and approved it
  return askAtBorder([sendingAddress(address)], turn);
}

export async function switchTab(id: number, turn: Turn): Promise<Done> {
  const wanted = (await usableTabs()).find((one) => one.id === id)?.tab;
  if (!wanted) return { result: refuse("no_such_tab"), site: null };
  const site = wanted.url ? new URL(wanted.url).origin : null; // Chrome only tells it for web pages
  const problem = await allow({ sites: site ? [site] : [] }, turn);
  if (problem) return { result: refuse(problem), site };
  const tab = await useTab(id); // it may have been closed while you were asked
  return tab ? arrive("switch_tab", tab.url ?? "", turn) : { result: refuse("no_such_tab"), site };
}

/** The agent only gets the address if the pass covers its site, because a page can send it on to another one. */
async function arrive(tool: "open_page" | "switch_tab", address: string, turn: Turn): Promise<Done> {
  const site = address ? new URL(address).origin : null;
  const problem = await allow({ sites: site ? [site] : [] }, turn);
  return { result: problem ? refuse(problem) : { ok: true, tool, address }, site, reached: site ? [site] : undefined };
}
