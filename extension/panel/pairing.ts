// Asks the user to compare the pairing number with the one in their terminal.
import type { PanelAnswer } from "../panel-messages.ts";
import { ask, timeToRead } from "./ask.ts";
import { element } from "./element.ts";

const box = document.querySelector<HTMLElement>("#pairing")!;
let shown: string | undefined; // the number

export function showPairing({ pairingNumber }: PanelAnswer): void {
  if (pairingNumber === shown) return;
  shown = pairingNumber;
  box.hidden = !pairingNumber;
  box.replaceChildren(...(pairingNumber ? contentOf(pairingNumber) : []));
  if (pairingNumber) box.scrollIntoView();
}

function contentOf(number: string): HTMLElement[] {
  const connect = element("button", "Connect");
  const no = element("button", "No");
  connect.addEventListener("click", async () => showPairing(await ask({ do: "answer_pairing", number, yes: true })));
  no.addEventListener("click", async () => showPairing(await ask({ do: "answer_pairing", number, yes: false })));
  connect.disabled = true;
  void timeToRead().then(() => (connect.disabled = false)); // so that a double click can't say yes
  const code = element("output", number);
  code.id = "number";
  return [
    element("h2", "Is this the number in your terminal?"),
    code,
    element("p", 'Press "Connect" only if you started Kavach\'s setup yourself, and it shows the same number.'),
    connect,
    no,
  ];
}
