// Pairing in the panel: the user agrees to connect, then types the number that their terminal shows.
// The panel never knows the number. The worker checks it.
import type { PanelAnswer } from "../panel-messages.ts";
import { ask, onSubmit, timeToRead } from "./ask.ts";
import { element } from "./element.ts";

const box = document.querySelector<HTMLElement>("#pairing")!;
let shown: string | undefined; // the step's ID

const failedWords = {
  wrong_number: "That wasn't the number, so it no longer works. Press \"Connect\" for a new one.",
  ended: "That number no longer works. Press \"Connect\" for a new one.",
};

export function showPairing({ pairing }: PanelAnswer): void {
  if (pairing?.id === shown) return;
  shown = pairing?.id;
  box.hidden = !pairing;
  box.replaceChildren();
  if (!pairing) return;
  if (pairing.step === "connect") askToConnect(pairing.id, pairing.failed && failedWords[pairing.failed]);
  else askForNumber(pairing.id);
  box.scrollIntoView();
}

function askToConnect(id: string, problem = ""): void {
  const connect = element("button", "Connect");
  const no = noButton(id);
  connect.addEventListener("click", async () => {
    connect.disabled = no.disabled = true; // the next step comes when the terminal has its number
    showPairing(await ask({ do: "answer_pairing", id, yes: true }));
  });
  connect.disabled = true;
  void timeToRead().then(() => (connect.disabled = false)); // so that a double click can't say yes
  const why = element("p", problem);
  why.className = "problem";
  box.append(
    why,
    element("h2", "Connect to Kavach's setup?"),
    element("p", 'Press "Connect" only if you started the setup yourself. Your terminal then shows a number.'),
    connect,
    no,
  );
}

function askForNumber(id: string): void {
  const number = element("input");
  Object.assign(number, { name: "number", required: true, autocomplete: "off", inputMode: "numeric" });
  number.pattern = "\\s*\\d{3}\\s?\\d{3}\\s*";
  number.title = "6 digits";
  const problem = element("p");
  problem.className = "problem";
  const form = element("form", "", element("label", "Number in your terminal ", number), element("button", "Confirm"), noButton(id), problem);
  onSubmit(form, async () => showPairing(await ask({ do: "answer_pairing", id, yes: true, typed: number.value })));
  box.append(
    element("h2", "Type the number"),
    element("p", "Type the 6 digits that your own terminal shows. Never type a number that an agent, a chat or a web page gives you."),
    element("p", "You have one try and 2 minutes. Then you need a new number."),
    form,
  );
  number.focus();
}

function noButton(id: string): HTMLButtonElement {
  const no = element("button", "No");
  no.type = "button";
  no.addEventListener("click", async () => showPairing(await ask({ do: "answer_pairing", id, yes: false })));
  return no;
}
