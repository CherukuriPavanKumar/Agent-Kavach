// The only way out: every result passes through here on its way to the agent, and is masked.
import type { ToolResult } from "../../shared/messages.ts";
import { emptyBook, findLabel, type LabelBook } from "./labels.ts";
import { maskAddress, maskPage, maskTexts, type MaskInput } from "./masking.ts";
import { splitPage } from "./parts.ts";
import { localStore, sessionStore } from "./store.ts";
import type { Vault } from "./vault.ts";

const LABELS = "labels"; // in sessionStore: what each label stands for
const NEXT_LABELS = "nextLabels"; // in localStore, so that a label's number is never used again
/** In sessionStore: the IDs of the logins Kavach has filled since the vault was unlocked. */
export const FILLED_LOGINS = "filledLogins";

/** Masks a result. A page is also split, and only the part that was asked for is kept. */
export async function prepare(result: ToolResult, vault: Vault, part = 1): Promise<ToolResult> {
  if (!result.ok || (result.tool !== "open_page" && result.tool !== "read_page")) return result;

  const input = await maskInput(vault);
  let masked: ToolResult;
  if (result.tool === "open_page") {
    masked = { ...result, address: maskAddress(result.address, input) };
  } else {
    const parts = splitPage(maskPage(result.page, input));
    masked = { ...result, page: parts[part - 1] ?? parts.at(-1)! };
  }
  await saveBook(input.book);
  return masked;
}

/** A dropdown's options as the agent has seen them. One that can't be chosen stays null. */
export async function maskOptions(options: (string | null)[], site: string, vault: Vault): Promise<(string | null)[]> {
  const input = await maskInput(vault);
  const masked = maskTexts(options.map((option) => option ?? ""), site, input);
  await saveBook(input.book);
  return masked.map((option, i) => (options[i] === null ? null : option));
}

/** The value a label stands for, and the sites where Kavach has seen it. */
export async function knownLabel(label: string, vault: Vault): Promise<{ value: string; seenOn: string[] } | null> {
  const known = findLabel(await loadBook(), label);
  if (!label.startsWith("MY_")) return known ?? null;
  const detail = (await vault.details()).find((detail) => detail.label === label);
  if (!detail) return null;
  // After an edit, the value that was seen is no longer yours, so what is known about it doesn't count.
  return known && detail.values.includes(known.value) ? known : { value: detail.values[0]!, seenOn: [] };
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

/** Opened for this one check, and never stored. */
async function filledPasswords(vault: Vault): Promise<string[]> {
  const ids = ((await sessionStore.get(FILLED_LOGINS)) as string[] | undefined) ?? [];
  const saved = new Set((await vault.logins()).map(({ id }) => id)); // one may have been deleted since
  const logins = await Promise.all(ids.filter((id) => saved.has(id)).map((id) => vault.openLogin(id)));
  return logins.map(({ password }) => password);
}
