// What only a new user sees: Kavach waits for the setup in the terminal, and, when the vault is made, the one thing to do next.
import { EXAMPLE, SETUP_COMMAND, stepNumber } from "../../shared/start.ts";
import type { PanelAnswer } from "../panel-messages.ts";
import { act } from "./ask.ts";
import { announce } from "./header.ts";

const start = document.querySelector<HTMLElement>("#start")!;
const next = document.querySelector<HTMLElement>("#next")!;
const createStep = document.querySelector<HTMLElement>("#create .step")!;
const command = start.querySelector<HTMLElement>("#command")!;
const tryAgain = start.querySelector<HTMLButtonElement>("#try-again")!;

/** Setup answers within this time if it runs. */
const FOUND_WITHIN_MS = 5000;
let lookingSince = 0;

/** Whether the vault can be made now. The first time, Kavach connects to setup before that. */
export function isConnectedFirst({ status }: PanelAnswer): boolean {
  return status !== "not_paired";
}

export function showFirstTime(answer: PanelAnswer): void {
  const isWaiting = answer.vault === "none" && answer.status === "not_paired" && !answer.pairing;
  if (!isWaiting) lookingSince = 0;
  else lookingSince ||= Date.now();
  start.hidden = !isWaiting;
  if (isWaiting) showWaiting(answer.declined ? "declined" : Date.now() - lookingSince < FOUND_WITHIN_MS ? "looking" : "not_running");

  createStep.hidden = !answer.isNew;
  next.hidden = !isNextShown(answer);
}

/** Until the first agent has connected. */
export function isNextShown({ vault, status, isNew, pairing }: PanelAnswer): boolean {
  return vault === "unlocked" && status === "waiting" && isNew && !pairing;
}

const waitingWords = {
  looking: ["Looking for setup", "Kavach connects to the setup in your terminal. This takes a moment."],
  not_running: ["Setup isn't running", "Run this in your own terminal. It continues where it stopped:"],
  declined: ["Not connected", "You pressed “No”, so nothing is connected."],
} as const;

function showWaiting(why: keyof typeof waitingWords): void {
  const [title, about] = waitingWords[why];
  start.querySelector("h2")!.textContent = title;
  start.querySelector("#about-setup")!.textContent = about;
  command.hidden = why !== "not_running";
  tryAgain.hidden = why !== "declined";
}

/** A button that copies a text, and says so for a moment. */
function copyOnPress(button: HTMLButtonElement, text: string): void {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    const isCopied = await navigator.clipboard.writeText(text).then(() => true, () => false);
    button.textContent = isCopied ? "Copied" : "Select the text above to copy it";
    announce(button.textContent);
    setTimeout(() => (button.textContent = label), 3000);
  });
}

start.querySelector(".step")!.textContent = stepNumber("connect");
createStep.textContent = stepNumber("passphrase");
command.querySelector("code")!.textContent = SETUP_COMMAND;
copyOnPress(command.querySelector("button")!, SETUP_COMMAND);
tryAgain.addEventListener("click", () => act({ do: "pair_again" }));
next.querySelector("blockquote")!.textContent = EXAMPLE;
copyOnPress(next.querySelector("button")!, EXAMPLE);
