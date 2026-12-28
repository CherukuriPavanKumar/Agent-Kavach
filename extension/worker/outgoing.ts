// The only way out: every result passes through here on its way to the agent, and is masked.
import type { ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import { readableAddress, showsPrivate } from "./border-rules.ts";
import type { Border } from "./border.ts";
import { emptyBook, findLabel, type LabelBook } from "./labels.ts";
import { hidePasswords, maskAddress, maskPage, maskTexts, stringsOf, type MaskInput } from "./masking.ts";
import { withoutMarks, type MarkedPage } from "./marks.ts";
import { choose, type Wanted } from "./page-choice.ts";
import { siteInSandbox, withPlainFrames } from "./sandbox.ts";
import { localStore, sessionStore } from "./store.ts";
import { codeAt } from "./totp.ts";
import type { FilledLogin, Vault } from "./vault.ts";
import { emptyWords, noteYourText, type YourWords } from "./your-words.ts";

const LABELS = "labels"; // in sessionStore: what each label stands for
const NEXT_LABELS = "nextLabels"; // in localStore, so that a label's number is never used again
const FILLED_LOGINS = "filledLogins"; // in sessionStore: the logins typed since the vault was unlocked
const FILLED_CODES = "filledCodes"; // in sessionStore: whose one-time codes were typed, and for which time. Never the code.
const YOUR_WORDS = "yourWords"; // in sessionStore, so a lock clears it: fingerprints of what you typed during your turn

/**
 * Masks a result. Of a page, the agent gets only what "wanted" says, or an outline. Remembers which site it is from.
 * "loggedIn" are the sites on it with a way to log out.
 */
export async function prepare(result: ToolResult, vault: Vault, border: Border, wanted: Wanted = {}, loggedIn: string[] = []): Promise<ToolResult> {
  if (!result.ok && result.stillOn) {
    const input = await maskInput(vault);
    const stillOn = await maskAddress(result.stillOn, input);
    if (stillOn) await border.noteRead(new URL(result.stillOn).origin, [pathOf(stillOn)], false);
    await saveLabels(input);
    return { ...result, stillOn };
  }
  if (!result.ok || (result.tool !== "open_page" && result.tool !== "switch_tab" && result.tool !== "read_page")) return result;

  const input = await maskInput(vault);
  let masked: ToolResult;
  if (result.tool !== "read_page") {
    const address = await maskAddress(result.address, input);
    masked = { ...result, address };
    if (address) await border.noteRead(new URL(result.address).origin, [pathOf(address)], false);
  } else {
    const whole = await maskPage(result.page, input);
    const page = await choose(whole, wanted, new URL(result.page.address).origin);
    if (typeof page === "string") return refuse(page);
    masked = { ...result, page: withPlainFrames(withoutMarks(page)) };
    await notePage(result.page, whole, page, border, loggedIn);
  }
  await saveLabels(input);
  return masked;
}

/** Notes each text under the site it came from. A sign of a private page counts anywhere in "whole", also if it wasn't sent. */
async function notePage(unmasked: MarkedPage, whole: MarkedPage, sent: MarkedPage, border: Border, loggedIn: string[]): Promise<void> {
  const pageSite = new URL(unmasked.address).origin;
  // Text that the page itself has put into a sandboxed frame is part of the page. Other frames are apart from it.
  // If a frame's name itself was masked, nothing matches it, so Kavach only asks more.
  const siteOf = (item: { frame?: string }) => (item.frame === undefined || item.frame === "null" ? pageSite : siteInSandbox(item.frame) ?? item.frame);
  const textsFrom = (site: string) => [
    ...(sent.outline ?? []).filter((entry) => siteOf(entry) === site).map(({ heading }) => heading),
    ...sent.items.filter((item) => siteOf(item) === site).flatMap(stringsOf),
  ];
  const frames = new Set(whole.items.map(siteOf)).difference(new Set([pageSite]));
  for (const site of frames) {
    const items = whole.items.filter((item) => siteOf(item) === site);
    const isPrivate = loggedIn.includes(site) || showsPrivate({ title: "", address: "", items });
    await border.noteRead(site, textsFrom(site), isPrivate);
  }
  for (const [i, tab] of (sent.tabs ?? []).entries()) {
    if (tab.address) await border.noteRead(new URL(unmasked.tabs![i]!.address).origin, [pathOf(tab.address)], false);
  }
  const isPrivate = loggedIn.includes(pageSite) || showsPrivate(whole);
  await border.noteRead(pageSite, [sent.title, pathOf(sent.address), ...textsFrom(pageSite)], isPrivate); // last, as the site read last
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
  const masked = await maskTexts(options.map((option) => option ?? ""), site, input);
  await saveLabels(input);
  return masked.map((option, i) => (options[i] === null ? null : option));
}

/** Masks what stands in a receipt: the agent's own words, and names of sites. Remembers nothing, so it can run beside a request. */
export async function maskForReceipt(goal: string, sites: string[], vault: Vault): Promise<{ goal: string; sites: Map<string, string> }> {
  const input = await maskInput(vault);
  const masked = new Map<string, string>();
  for (const site of sites) {
    // One that isn't an address is one of Kavach's own words for a site that it can't name.
    masked.set(site, URL.canParse(site) ? (await maskAddress(site, input)).replace(/\/$/, "") : site);
  }
  return { goal: (await maskTexts([goal], "", input))[0]!, sites: masked };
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
  return { passwords: await filledPasswords(vault), details: await vault.details(), yours: await loadYours(), book: await loadBook() };
}

/** What you typed is saved too, because each text has the number of its label. */
async function saveLabels({ book, yours }: MaskInput): Promise<void> {
  if (yours.texts.length > 0) await sessionStore.set(YOUR_WORDS, yours);
  await sessionStore.set(LABELS, book.labels);
  await localStore.set(NEXT_LABELS, book.next);
}

async function loadBook(): Promise<LabelBook> {
  const labels = (await sessionStore.get(LABELS)) as LabelBook["labels"] | undefined;
  const next = (await localStore.get(NEXT_LABELS)) as LabelBook["next"] | undefined;
  return { labels: labels ?? [], next: next ?? emptyBook().next };
}

/** Notes what you have typed in a field during your turn. Only a fingerprint is kept. */
export async function noteYours(field: string, text: string, vault: Vault): Promise<void> {
  const untilLock = vault.untilLock();
  if ((await vault.state()) !== "unlocked") return;
  const yours = await loadYours();
  await noteYourText(yours, field, text);
  await sessionStore.set(YOUR_WORDS, yours);
  if (untilLock.aborted) await forgetYours(); // the lock may have come just before it was saved
}

/** For a new agent session. A lock does the same. */
export function forgetYours(): Promise<void> {
  return sessionStore.remove(YOUR_WORDS);
}

async function loadYours(): Promise<YourWords> {
  return ((await sessionStore.get(YOUR_WORDS)) as YourWords | undefined) ?? emptyWords();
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

type FilledCode = FilledLogin & { period: number };

/** Call this before typing a one-time code. "period" says for which time it was made. */
export async function noteFilledCode(id: string, period: number, vault: Vault): Promise<void> {
  const code = { ...(await vault.encryptedLogin(id)), period };
  await sessionStore.set(FILLED_CODES, [...(await filledCodes()), code]);
}

async function filledCodes(): Promise<FilledCode[]> {
  return ((await sessionStore.get(FILLED_CODES)) as FilledCode[] | undefined) ?? [];
}

/** The passwords and one-time codes that were typed. Opened, or made again, for this one check, and never stored. */
async function filledPasswords(vault: Vault): Promise<string[]> {
  const logins = await Promise.all((await filledLogins()).map((login) => vault.openEncrypted(login)));
  const codes = (await filledCodes()).map(async ({ period, ...login }) => codeAt((await vault.openEncrypted(login)).code!, period));
  return [...logins.map(({ password }) => password), ...(await Promise.all(codes)).flatMap(waysToWrite)];
}

/** A page may show a code in two halves. */
function waysToWrite(code: string): string[] {
  const middle = code.length / 2;
  return [code, `${code.slice(0, middle)} ${code.slice(middle)}`, `${code.slice(0, middle)}-${code.slice(middle)}`];
}
