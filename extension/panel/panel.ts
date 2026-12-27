// Kavach's side panel: picks the screen for the vault's state, shows the connection, and pairs.
import type { PanelAnswer } from "../panel-messages.ts";
import type { LinkStatus } from "../worker/link.ts";
import { suggestPassphrase } from "../worker/passphrase.ts";
import type { VaultState } from "../worker/vault.ts";
import { ask, onSubmit } from "./ask.ts";
import { clearEntries, loadEntries } from "./entries.ts";
import { words } from "./words.ts";

const statusWords: Record<LinkStatus, string> = {
  not_paired: "Not paired",
  pairing: "Not paired yet. Waiting for the code.",
  waiting: "Paired. Waiting for an agent to start.",
  connected: "Connected",
};

const createForm = document.querySelector<HTMLFormElement>("#create")!;
const suggestion = document.querySelector<HTMLElement>("#suggestion")!;
const unlockForm = document.querySelector<HTMLFormElement>("#unlock")!;
const unlockedBox = document.querySelector<HTMLElement>("#unlocked")!;
const statusText = document.querySelector<HTMLElement>("#status")!;
const pairingBox = document.querySelector<HTMLElement>("#pairing")!;
const codeText = document.querySelector<HTMLElement>("#code")!;

let screen: VaultState | null = null; // the one on show

function show(answer: PanelAnswer): void {
  if (answer.vault !== screen) showScreen(answer.vault);

  statusText.textContent = statusWords[answer.status];
  if (answer.code) codeText.textContent = answer.code;
  if (answer.status !== "pairing") codeText.textContent = ""; // the code is used up or too old
  pairingBox.hidden = codeText.textContent === "";
}

function showScreen(next: VaultState): void {
  screen = next;
  createForm.hidden = next !== "none";
  unlockForm.hidden = next !== "locked";
  unlockedBox.hidden = next !== "unlocked";

  // Leave nothing secret behind on the screens that are now hidden.
  createForm.reset();
  suggestion.textContent = "";
  unlockForm.reset();
  clearEntries();

  if (next === "unlocked") void loadEntries();
  if (next === "locked") unlockForm.querySelector("input")!.focus();
}

onSubmit(createForm, async (fields) => {
  const passphrase = String(fields.get("passphrase"));
  if (passphrase !== fields.get("again")) throw new Error("The two passphrases are different.");
  show(await ask({ do: "create_vault", passphrase }));
});

onSubmit(unlockForm, async (fields) => {
  show(await ask({ do: "unlock", passphrase: String(fields.get("passphrase")) }));
});

// Chrome says when the saved vault changes, here or in another window's panel. This is what redraws the lists.
chrome.storage.local.onChanged.addListener((changes) => {
  if ("vault" in changes && screen === "unlocked") void loadEntries();
});

document.querySelector("#suggest")!.addEventListener("click", () => {
  suggestion.textContent = suggestPassphrase(words);
});
document.querySelector("#lock")!.addEventListener("click", async () => show(await ask({ do: "lock" })));
document.querySelector("#pair")!.addEventListener("click", async () => show(await ask({ do: "pair" })));

show(await ask({ do: "opened" }));
// Asking every second also keeps the worker running while a code is showing.
setInterval(async () => show(await ask({ do: "status" })), 1000);
