// Kavach's side panel: picks the screen for the vault's state, shows the connection, and pairs.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import type { LinkStatus } from "../worker/link.ts";
import { suggestPassphrase } from "../worker/passphrase.ts";
import { RECORD } from "../worker/record.ts";
import type { VaultState } from "../worker/vault.ts";
import { showQuestion } from "../approval/question.ts";
import { showTurn } from "../approval/turn.ts";
import { clearBackup, onRestore } from "./backup.ts";
import { ask, onSecondPress, onSubmit, problemOf } from "./ask.ts";
import { clearEntries, loadEntries } from "./entries.ts";
import { showHeld } from "./held.ts";
import { showPairing } from "./pairing.ts";
import { showPass } from "./pass.ts";
import { showReceipt } from "./receipt.ts";
import { clearRecord, loadRecord } from "./record.ts";
import { words } from "./words.ts";

const statusWords: Record<LinkStatus, string> = {
  not_paired: "Not paired",
  looking: "Looking for Kavach's setup command…",
  comparing: "Waiting for you to compare the number.",
  waiting: "Paired. Waiting for an agent to start.",
  connected: "Connected",
};

const createForm = document.querySelector<HTMLFormElement>("#create")!;
const suggestion = document.querySelector<HTMLElement>("#suggestion")!;
const unlockForm = document.querySelector<HTMLFormElement>("#unlock")!;
const deleteVault = document.querySelector<HTMLButtonElement>("#delete-vault")!;
const unlockedBox = document.querySelector<HTMLElement>("#unlocked")!;
const activityBox = document.querySelector<HTMLElement>("#activity")!;
const statusText = document.querySelector<HTMLElement>("#status")!;
const pairButton = document.querySelector<HTMLButtonElement>("#pair")!;
const howToPair = document.querySelector<HTMLElement>("#how-to-pair")!;

let screen: VaultState | null = null; // the one on show
let lockPressed = false;

function show(answer: PanelAnswer): void {
  if (answer.vault !== screen) showScreen(answer.vault);
  showQuestion(answer.question);
  showTurn(answer);
  showPass(answer);
  showReceipt(answer.receipt);
  showHeld(answer.held ?? []);

  statusText.textContent = statusWords[answer.status];
  howToPair.hidden = answer.status !== "not_paired" && answer.status !== "looking";
  pairButton.textContent = answer.status === "not_paired" ? "Pair" : "Pair again";
  showPairing(answer);
}

function showScreen(next: VaultState): void {
  const lockedByItself = screen === "unlocked" && next === "locked" && !lockPressed;
  lockPressed = false;
  screen = next;
  createForm.hidden = next !== "none";
  unlockForm.hidden = next !== "locked";
  unlockedBox.hidden = next !== "unlocked";
  activityBox.hidden = next !== "unlocked";

  // Leave nothing secret behind on the screens that are now hidden.
  createForm.reset();
  suggestion.textContent = "";
  unlockForm.reset();
  unlockForm.querySelector("details")!.open = false;
  clearEntries();
  clearRecord();
  clearBackup(next);

  if (next === "unlocked") {
    void loadEntries();
    void loadRecord();
  }
  if (next === "locked") unlockForm.querySelector("input")!.focus();
  if (lockedByItself) {
    problemOf(unlockForm).textContent =
      "Kavach locks after 30 minutes without agent activity. Anything you hadn't saved was cleared.";
  }
}

onSubmit(createForm, async (fields) => {
  const passphrase = String(fields.get("passphrase"));
  if (passphrase !== fields.get("again")) throw new Error("The two passphrases are different.");
  show(await ask({ do: "create_vault", passphrase }));
});

onSubmit(unlockForm, async (fields) => {
  show(await ask({ do: "unlock", passphrase: String(fields.get("passphrase")) }));
});

onSecondPress(deleteVault, "Really delete everything?", async () => show(await ask({ do: "delete_vault" })));

onRestore(async (request) => {
  lockPressed = true; // you will know why it is locked
  try {
    show(await ask(request));
  } finally {
    lockPressed = false;
  }
});

// Chrome says when the saved vault changes, here or in another window's panel. This is what redraws the lists.
chrome.storage.local.onChanged.addListener((changes) => {
  if ("vault" in changes && screen === "unlocked") void loadEntries();
});

chrome.storage.session.onChanged.addListener((changes) => {
  if (RECORD in changes && screen === "unlocked") void loadRecord();
});

document.querySelector("#suggest")!.addEventListener("click", () => {
  suggestion.textContent = suggestPassphrase(words);
});
document.querySelector("#lock")!.addEventListener("click", async () => {
  lockPressed = true;
  show(await ask({ do: "lock" }));
});
pairButton.addEventListener("click", async () => show(await ask({ do: "pair_again" })));

// A key that is held down repeats, and would press a button again and again.
document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.repeat && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
});

async function refresh(request: PanelRequest): Promise<void> {
  try {
    show(await ask(request));
  } catch (error) {
    statusText.textContent = (error as Error).message; // the next try may work
  }
}

void refresh({ do: "opened" });
// Asking every second also keeps the worker running while a number is showing.
setInterval(() => refresh({ do: "status" }), 1000);
