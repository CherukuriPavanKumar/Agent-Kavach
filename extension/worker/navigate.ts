// The tools that bring the agent to a page: open_page and switch_tab.
import { refuse } from "../../shared/refusals.ts";
import { checkAddress } from "./address.ts";
import type { Done } from "./record.ts";
import { openInKavachTab } from "./tab.ts";
import { kavachTab, usableTabs, useTab } from "./tabs.ts";
import { allow, whyStopped, type Turn } from "./turn.ts";

export async function openPage(wanted: string, turn: Turn): Promise<Done> {
  const address = checkAddress(wanted);
  if (!address) return { result: refuse("bad_address"), site: null };
  const site = new URL(address).origin;
  const problem = (await allow({ sites: [site] }, turn)) ?? (await whyStopped(turn));
  if (problem) return { result: refuse(problem), site };
  await openInKavachTab(address);
  return arrive("open_page", checkAddress((await kavachTab())?.url ?? "") ?? address, turn); // it may have moved on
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
  return { result: problem ? refuse(problem) : { ok: true, tool, address }, site };
}
