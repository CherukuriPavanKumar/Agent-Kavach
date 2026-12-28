// Remembers which sites the agent has read, the masked text it got from the public ones, and what the agent wrote,
// until its session ends.
// What the agent wants to send elsewhere is compared with this: see border-rules.ts.
import { UNKNOWN, type Source } from "./border-rules.ts";
import type { AgentSession } from "./session.ts";
import type { Store } from "./store.ts";
import { READ_SITES } from "./vault.ts";

export type Border = ReturnType<typeof createBorder>;

/** In characters. Chrome counts up to 3 bytes for each, and allows 10 MB for everything together. */
export const MAX_TEXT = 1_000_000;

/** What the agent wrote itself. In characters too. */
export const MAX_WRITTEN = 100_000;

const WRITTEN = "written"; // in session storage. A lock clears it. If it isn't there, what was written is no longer known.
const READ_TEXTS = "readTexts"; // in session storage. A lock clears it, but not READ_SITES.

type Site = { site: string; isPrivate: boolean };
type Memory = { sites: Site[]; texts: Record<string, string[]> }; // the site read longest ago comes first

export function createBorder({ session, agent }: { session: Store; agent: AgentSession }) {
  async function load(): Promise<Memory> {
    const saved = (await session.get(READ_SITES)) as Site[] | undefined;
    const texts = ((await session.get(READ_TEXTS)) as Memory["texts"] | undefined) ?? {};
    // If something was read, but not a single site is known, then the memory was lost.
    const sites = saved ?? ((await agent.had("hasRead")) ? [{ site: UNKNOWN, isPrivate: true }] : []);
    // A site whose text is gone counts as private from then on: nothing can be compared with it.
    return { sites: sites.map(({ site, isPrivate }) => ({ site, isPrivate: isPrivate || !texts[site] })), texts };
  }

  async function save({ sites, texts }: Memory): Promise<void> {
    await agent.note("hasRead", true); // first, so that a restart can't come in between
    await session.set(READ_SITES, sites);
    await session.set(READ_TEXTS, texts);
  }

  /** Call this before the agent gets the texts, with exactly what it will get. */
  async function noteRead(site: string, texts: string[], isPrivate: boolean): Promise<void> {
    const withWords = texts.filter((text) => /[\p{L}\p{N}]/u.test(text));
    if (withWords.length === 0 && !isPrivate) return;
    const memory = await load();
    const known = memory.sites.find((one) => one.site === site);
    const now = { site, isPrivate: isPrivate || (known?.isPrivate ?? false) };
    memory.sites = [...memory.sites.filter((one) => one !== known), now];
    if (!now.isPrivate) memory.texts[site] = [...new Set([...(memory.texts[site] ?? []), ...withWords])];
    await save(fit(memory, now));
  }

  async function markPrivate(site: string): Promise<void> {
    await noteRead(site, [], true);
  }

  async function sources(): Promise<Source[]> {
    const { sites, texts } = await load();
    return sites.map(({ site, isPrivate }) => ({ site, text: isPrivate ? null : texts[site]!.join("\n") }));
  }

  /** Call this before a text of the agent goes to a page, because the page can make a link of it. */
  async function noteWritten(texts: string[]): Promise<void> {
    const before = await written();
    if (!before) return;
    const all = [...new Set([...before, ...texts.filter((text) => text.trim() !== "")])];
    if (all.join("").length > MAX_WRITTEN) await session.remove(WRITTEN);
    else await session.set(WRITTEN, all);
  }

  /** Null if it isn't known any more, after a lock or a browser restart, or because it was too much. */
  async function written(): Promise<string[] | null> {
    return ((await session.get(WRITTEN)) as string[] | undefined) ?? null;
  }

  /** For a new agent session, which has read and written nothing yet. */
  async function forgetSession(): Promise<void> {
    await session.remove(READ_SITES);
    await session.remove(READ_TEXTS);
    await session.set(WRITTEN, []);
  }

  return { noteRead, markPrivate, sources, noteWritten, written, forgetSession };
}

/** Keeps no text of private sites. If the rest is too much, the site read longest ago counts as private too. */
function fit({ sites, texts }: Memory, latest: Site): Memory {
  const sizeOf = ({ site }: Site) => (texts[site] ?? []).reduce((size, text) => size + text.length, 0);
  if (sizeOf(latest) > MAX_TEXT) latest.isPrivate = true; // too much on its own
  let size = sites.reduce((sum, one) => sum + (one.isPrivate ? 0 : sizeOf(one)), 0);
  for (const one of sites) {
    if (size <= MAX_TEXT) break;
    if (one.isPrivate) continue;
    size -= sizeOf(one);
    one.isPrivate = true;
  }
  const kept = sites.filter(({ isPrivate }) => !isPrivate).map(({ site }) => [site, texts[site]!]);
  return { sites, texts: Object.fromEntries(kept) };
}
