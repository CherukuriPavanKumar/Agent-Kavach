// Pairing in the panel: the user agrees to connect, then types the number that their terminal shows.
// The panel never knows the number. The worker checks it.
import { stepNumber } from "../../shared/start.ts";
import type { PanelAnswer } from "../panel-messages.ts";
import { keepFitting } from "../approval/fit.ts";
import { mainButton, screen } from "../approval/screen.ts";
import { ask, onSubmit, timeToRead } from "./ask.ts";
import type { CardText } from "./card.ts";
import { element } from "./element.ts";
import { announce } from "./header.ts";

const box = document.querySelector<HTMLElement>("#pairing")!;
let shown: string | undefined; // the step's ID
keepFitting(box);

const failedWords = {
  wrong_number: "That wasn't the number, so it no longer works. Press “Connect” for a new one.",
  too_late: "The 2 minutes are over, so that number no longer works. Press “Connect” for a new one.",
  ended: "That number no longer works. Press “Connect” for a new one.",
};

export function showPairing({ pairing, vault }: PanelAnswer): void {
  if (pairing?.id === shown) return;
  shown = pairing?.id;
  setupCard.label = vault === "none" ? stepNumber("connect") : "Connection"; // the step is only for a new user
  box.hidden = !pairing;
  box.replaceChildren();
  if (!pairing) return;
  if (pairing.step === "connect") askToConnect(pairing.id, pairing.failed && failedWords[pairing.failed]);
  else askForNumber(pairing.id);
  box.scrollIntoView();
}

const setupCard: CardText = { label: "Connection", title: "Kavach's setup", about: "wants to connect an agent" };

function askToConnect(id: string, problem = ""): void {
  const connect = mainButton("Connect");
  const no = noButton(id);
  connect.addEventListener("click", async () => {
    connect.disabled = no.disabled = true; // the next step comes when the terminal has its number
    showPairing(await ask({ do: "answer_pairing", id, yes: true }));
  });
  connect.disabled = true;
  void timeToRead().then(() => (connect.disabled = false)); // so that a double click can't say yes
  const why = element("p", problem);
  why.className = "problem";
  box.append(...screen({
    card: setupCard,
    heading: "Connect to Kavach's setup?",
    content: [why, element("p", "Press “Connect” only if you started the setup yourself. Your terminal then shows a number.")],
    buttons: [connect, no],
    note: "Kavach's setup runs in your own terminal, on this computer.",
  }));
  announce("Kavach needs your answer. A setup wants to connect.");
  box.querySelector("h2")!.focus({ preventScroll: true }); // so that the keyboard starts here, and on no button
}

function askForNumber(id: string): void {
  const number = element("input");
  Object.assign(number, { name: "number", required: true, autocomplete: "off", inputMode: "numeric", className: "digits" });
  number.pattern = "\\s*\\d{3}\\s?\\d{3}\\s*";
  number.title = "6 digits";
  const problem = element("p");
  problem.className = "problem";
  const confirm = element("button", "Confirm");
  confirm.className = "main";
  const form = element("form", "", ...screen({
    card: setupCard,
    heading: "Type the number",
    content: [
      element("p", "Type the 6 digits that your own terminal shows. Never type a number that an agent, a chat or a web page gives you."),
      element("label", "Number in your terminal ", number),
      problem,
    ],
    buttons: [confirm, noButton(id)],
    note: "You have one try and 2 minutes. Then you need a new number.",
  }));
  onSubmit(form, async () => showPairing(await ask({ do: "answer_pairing", id, yes: true, typed: number.value })));
  box.append(form);
  number.focus();
}

function noButton(id: string): HTMLButtonElement {
  const no = mainButton("No");
  no.addEventListener("click", async () => showPairing(await ask({ do: "answer_pairing", id, yes: false })));
  return no;
}
