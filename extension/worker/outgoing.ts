// The only way out: every result passes through here on its way to the agent, and is masked.
import type { Page, PageItem, ToolResult } from "../../shared/messages.ts";
import { readableAddress, showsPrivate } from "./border-rules.ts";
import type { Border } from "./border.ts";
import { emptyBook, findLabel, type LabelBook } from "./labels.ts";
import { hidePasswords, maskAddress, maskPage, maskTexts, stringsOf, type MaskInput } from "./masking.ts";
import { splitPage } from "./parts.ts";
import { siteInSandbox, withPlainFrames } from "./sandbox.ts";
import { localStore, sessionStore } from "./store.ts";
import type { FilledLogin, Vault } from "./vault.ts";

const LABELS = "labels"; // in sessionStore: what each label stands for
const NEXT_LABELS = "nextLabels"; // in localStore, so that a label's number is never used again
const FILLED_LOGINS = "filledLogins"; // in sessionStore: the logins typed since the vault was unlocked

/**
 * Masks a result. A page is also split, and only the part that was asked for is kept. Remembers which site it is from.
 * "loggedIn" are the sites on it with a way to log out.
 */
export async function prepare(result: ToolResult, vault: Vault, border: Border, part = 1, loggedIn: string[] = []): Promise<ToolResult> {
  if (!result.ok || (result.tool !== "open_page" && result.tool !== "switch_tab" && result.tool !== "read_page")) return result;

  const input = await maskInput(vault);
  let masked: ToolResult;
  if (result.tool !== "read_page") {
    const address = maskAddress(result.address, input);
    masked = { ...result, address };
    if (address) await border.noteRead(new URL(result.address).origin, [pathOf(address)], false);
  } else {
    const whole = maskPage(result.page, input);
    const parts = splitPage(whole);
    const page = parts[part - 1] ?? parts.at(-1)!;
    masked = { ...result, page: withPlainFrames(page) };
    await notePage(result.page, whole, page, border, loggedIn);
  }
  await saveBook(input.book);
  return masked;
}

/** Notes each text under the site it came from. "whole" has all parts, because a sign of a private page can be in another one. */
async function notePage(unmasked: Page, whole: Page, sent: Page, border: Border, loggedIn: string[]): Promise<void> {
  const pageSite = new URL(unmasked.address).origin;
  // Text that the page itself has put into a sandboxed frame is part of the page. Other frames are apart from it.
  // If a frame's name itself was masked, nothing matches it, so Kavach only asks more.
  const siteOf = (item: PageItem) => (item.frame === undefined || item.frame === "null" ? pageSite : siteInSandbox(item.frame) ?? item.frame);
  const frames = new Set(whole.items.map(siteOf)).difference(new Set([pageSite]));
  for (const site of frames) {
    const itemsOf = ({ items }: Page) => items.filter((item) => siteOf(item) === site);
    const isPrivate = loggedIn.includes(site) || showsPrivate({ title: "", address: "", items: itemsOf(whole) });
    await border.noteRead(site, itemsOf(sent).flatMap(stringsOf), isPrivate);
  }
  for (const [i, tab] of (sent.tabs ?? []).entries()) {
    if (tab.address) await border.noteRead(new URL(unmasked.tabs![i]!.address).origin, [pathOf(tab.address)], false);
  }
  const texts = sent.items.filter((item) => siteOf(item) === pageSite).flatMap(stringsOf);
  const isPrivate = loggedIn.includes(pageSite) || showsPrivate(whole);
  await border.noteRead(pageSite, [sent.title, pathOf(sent.address), ...texts], isPrivate); // last, as the site read last
}

/** Remembers what the agent types or opens, to find links that a page makes of it. Never with a password that Kavach typed. */
export async function noteWritten(text: string, { vault, border }: { vault: Vault; border: Border }): Promise<void> {
  await border.noteWritten([hidePasswords(text, await filledPasswords(vault))]);
}

/** The part of a masked address that says more than which site it is. */
function pathOf(address: string): string {
  return readableAddress(address.replace(/^\w+:\/\/[^/]*/, "")); // not new URL, which can't read a label in a host
}

/** A dropdown's options as the agent has seen them. One that can't be chosen stays null. */
export async function maskOptions(options: (string | null)[], site: string, vault: Vault): Promise<(string | null)[]> {
  const input = await maskInput(vault);
  const masked = maskTexts(options.map((option) => option ?? ""), site, input);
  await saveBook(input.book);
  return masked.map((option, i) => (options[i] === null ? null : option));
}

/** The value a label stands for, and the sites where Kavach has seen it. Of a detail's values, one this site has shown. */
export async function knownLabel(
  label: string, site: string, vault: Vault,
): Promise<{ value: string; seenOn: string[] } | null> {
  const book = await loadBook();
  if (!label.startsWith("MY_")) return findLabel(book, label) ?? null;
  const detail = (await vault.details()).find((detail) => detail.label === label);
  if (!detail) return null;
  const seen = book.labels.find((one) => {
    return one.label === label && one.seenOn.includes(site) && detail.values.includes(one.value);
  });
  return seen ?? { value: detail.values[0]!, seenOn: [] };
}

/** For a new agent session: labels from the last one no longer mean anything. */
export function forgetLabels(): Promise<void> {
  return sessionStore.remove(LABELS);
}

async function maskInput(vault: Vault): Promise<MaskInput> {
  return { passwords: await filledPasswords(vault), details: await vault.details(), book: await loadBook() };
}

async function saveBook(book: LabelBook): Promise<void> {
  await sessionStore.set(LABELS, book.labels);
  await localStore.set(NEXT_LABELS, book.next);
}

async function loadBook(): Promise<LabelBook> {
  const labels = (await sessionStore.get(LABELS)) as LabelBook["labels"] | undefined;
  const next = (await localStore.get(NEXT_LABELS)) as LabelBook["next"] | undefined;
  return { labels: labels ?? [], next: next ?? emptyBook().next };
}

/** Call this before typing a login's password. From then on the password is masked, also if you change the login. */
export async function noteFilledLogin(id: string, vault: Vault): Promise<void> {
  const login = await vault.encryptedLogin(id);
  const filled = await filledLogins();
  if (!filled.some(({ sealed }) => sealed.iv === login.sealed.iv)) await sessionStore.set(FILLED_LOGINS, [...filled, login]);
}

async function filledLogins(): Promise<FilledLogin[]> {
  return ((await sessionStore.get(FILLED_LOGINS)) as FilledLogin[] | undefined) ?? [];
}

/** Opened for this one check, and never stored. */
async function filledPasswords(vault: Vault): Promise<string[]> {
  const logins = await Promise.all((await filledLogins()).map((login) => vault.openEncrypted(login)));
  return logins.map(({ password }) => password);
}
