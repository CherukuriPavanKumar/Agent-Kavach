// Kavach's side panel: picks the screen for the vault's state, shows the connection, and pairs.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import type { LinkStatus } from "../worker/link.ts";
import { suggestPassphrase } from "../worker/passphrase.ts";
import { RECORD } from "../worker/record.ts";
import type { VaultState } from "../worker/vault.ts";
import { showQuestion } from "../approval/question.ts";
import { showTurn } from "../approval/turn.ts";
import { clearBackup, onRestore } from "./backup.ts";
import { noteEntries } from "./activity.ts";
import { ask, onAnswer, onSecondPress, onSubmit, problemOf } from "./ask.ts";
import { clearEntries, hasLogins, loadEntries } from "./entries.ts";
import { isConnectedFirst, showFirstTime } from "./first-time.ts";
import { showState, showTrouble } from "./header.ts";
import { showHeld } from "./held.ts";
import { showIdle, showSilent } from "./idle.ts";
import { showPairing } from "./pairing.ts";
import { showPass } from "./pass.ts";
import { showReceipt } from "./receipt.ts";
import { clearRecord, loadRecord } from "./record.ts";
import { drawShields } from "./shield.ts";
import { stateOf } from "./state.ts";
import { openView, showTabs, viewNow } from "./tabs.ts";
import { words } from "./words.ts";

const statusWords: Record<LinkStatus, string> = {
  not_paired: "Not paired",
  looking: "Looking for Kavach's setup command…",
  pairing: "Pairing. Waiting for you.",
  waiting: "Paired. Waiting for an agent to start.",
  connected: "Connected",
};

const createForm = document.querySelector<HTMLFormElement>("#create")!;
const suggestion = document.querySelector<HTMLElement>("#suggestion")!;
const unlockForm = document.querySelector<HTMLFormElement>("#unlock")!;
const deleteVault = document.querySelector<HTMLButtonElement>("#delete-vault")!;
const lockButton = document.querySelector<HTMLButtonElement>("#lock")!;
const toSettings = document.querySelector<HTMLButtonElement>("#to-settings")!;
const statusText = document.querySelector<HTMLElement>("#status")!;
const pairButton = document.querySelector<HTMLButtonElement>("#pair")!;
const howToPair = document.querySelector<HTMLElement>("#how-to-pair")!;

let screen: VaultState | null = null; // the one on show
let lockPressed = false;
let last: PanelAnswer | undefined;

function show(answer: PanelAnswer): void {
  const before = last;
  last = answer;
  const state = stateOf(answer);
  showState(state);
  showTrouble(false);
  if (answer.vault !== screen) showScreen(answer.vault);
  // Whatever waits for you brings you to Now, once. A pass that ends brings you to its receipt,
  // unless you are busy in another tab or something still waits for you.
  const isNew = [answer.question?.id !== before?.question?.id && answer.question, answer.pairing?.id !== before?.pairing?.id && answer.pairing, answer.turn && !before?.turn];
  if (isNew.some(Boolean)) openView("now");
  else if (before?.pass && !answer.pass && answer.receipt && viewNow() === "now" && !answer.question && !answer.pairing && !answer.turn) openView("record");
  showTabs(answer.vault === "unlocked" && !answer.question && !answer.pairing && !answer.turn);
  toSettings.hidden = answer.vault === "unlocked" || answer.pairing !== undefined || viewNow() === "settings";
  lockButton.hidden = answer.vault !== "unlocked";

  showQuestion(answer.question, answer.pass !== undefined);
  showTurn(answer);
  showPass(answer, state);
  showFirstTime(answer);
  showIdle(answer, state, hasLogins());
  showReceipt(answer);
  showHeld(answer.held ?? []);

  statusText.textContent = statusWords[answer.status];
  howToPair.hidden = answer.status !== "not_paired" && answer.status !== "looking";
  pairButton.textContent = answer.status === "not_paired" ? "Pair" : "Pair again";
  showPairing(answer);
  showCreate(answer); // last, because a field that isn't on show yet can't get the focus
}

function showScreen(next: VaultState): void {
  const lockedByItself = screen === "unlocked" && next === "locked" && !lockPressed;
  lockPressed = false;
  screen = next;
  document.body.dataset.vault = next;
  unlockForm.hidden = next !== "locked";
  if (next !== "unlocked") openView("now"); // where you create or unlock it

  // Leave nothing secret behind on the screens that are now hidden.
  createForm.reset();
  suggestion.textContent = "";
  unlockForm.reset();
  unlockForm.querySelector("details")!.open = false;
  clearEntries();
  clearRecord();
  noteEntries([]);
  clearBackup(next);

  if (next === "unlocked") {
    void loadEntries();
    void loadRecord().then(noteEntries);
  }
  if (next === "locked") unlockForm.querySelector("input")!.focus();
  if (lockedByItself) {
    problemOf(unlockForm).textContent =
      "Kavach locks after 30 minutes without agent activity. Anything you hadn't saved was cleared.";
  }
}

function showCreate(answer: PanelAnswer): void {
  const wasHidden = createForm.hidden;
  createForm.hidden = answer.vault !== "none" || !isConnectedFirst(answer) || answer.pairing !== undefined;
  if (wasHidden && !createForm.hidden) createForm.querySelector("input")!.focus({ preventScroll: true });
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
    openView("now"); // where you unlock it, also if it was locked before
    unlockForm.querySelector("input")!.focus();
  } finally {
    lockPressed = false;
  }
});

// Chrome says when the saved vault changes, here or in another window's panel. This is what redraws the lists.
chrome.storage.local.onChanged.addListener((changes) => {
  if ("vault" in changes && screen === "unlocked") void loadEntries();
});

chrome.storage.session.onChanged.addListener((changes) => {
  if (RECORD in changes && screen === "unlocked") void loadRecord().then(noteEntries);
});

document.querySelector("#suggest")!.addEventListener("click", () => {
  suggestion.textContent = suggestPassphrase(words);
});
lockButton.addEventListener("click", async () => {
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
    const unsure = stateOf(null); // so nothing may look protected now
    showState(unsure);
    showTrouble(last !== undefined);
    if (last) showPass(last, unsure);
    else showSilent();
  }
}

drawShields();
onAnswer(show);
openView("now");
void refresh({ do: "opened" });
// Asking every second also keeps the worker running while you are pairing.
setInterval(() => refresh({ do: "status" }), 1000);
