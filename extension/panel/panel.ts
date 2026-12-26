// Kavach's side panel: shows the connection, and pairs with the server.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import type { LinkStatus } from "../worker/link.ts";

const statusWords: Record<LinkStatus, string> = {
  not_paired: "Not paired",
  pairing: "Not paired yet. Waiting for the code.",
  waiting: "Paired. Waiting for an agent to start.",
  connected: "Connected",
};

const statusText = document.querySelector<HTMLElement>("#status")!;
const pairButton = document.querySelector<HTMLButtonElement>("#pair")!;
const pairingBox = document.querySelector<HTMLElement>("#pairing")!;
const codeText = document.querySelector<HTMLElement>("#code")!;

function ask(request: PanelRequest): Promise<PanelAnswer> {
  return chrome.runtime.sendMessage(request);
}

function show({ status, code }: PanelAnswer): void {
  statusText.textContent = statusWords[status];
  if (code) codeText.textContent = code;
  if (status !== "pairing") codeText.textContent = ""; // the code is used up or too old
  pairingBox.hidden = codeText.textContent === "";
}

pairButton.addEventListener("click", async () => show(await ask({ do: "pair" })));

show(await ask({ do: "opened" }));
// Asking every second also keeps the worker running while a code is showing.
setInterval(async () => show(await ask({ do: "status" })), 1000);
