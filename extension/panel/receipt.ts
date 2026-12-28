// Shows the receipt of the pass that ended last, and saves a copy of it as a text file.
import { endLine, receiptParts, receiptText, type Receipt } from "../worker/receipt.ts";
import { ask } from "./ask.ts";
import { download, today } from "./download.ts";
import { claim, element } from "./element.ts";

const box = document.querySelector<HTMLElement>("#receipt")!;
let shown: string | undefined;

export function showReceipt(receipt: Receipt | undefined): void {
  const now = receipt && JSON.stringify(receipt);
  if (now === shown) return; // so that a button isn't replaced while you press it
  shown = now;
  box.hidden = !receipt;
  box.replaceChildren(...(receipt ? describe(receipt) : []));
}

function describe(receipt: Receipt): HTMLElement[] {
  const save = element("button", "Save a copy");
  save.addEventListener("click", () => download(receiptText(receipt), `kavach-receipt-${today()}.txt`, "text/plain"));
  const close = element("button", "Close");
  close.addEventListener("click", async () => showReceipt((await ask({ do: "close_receipt" })).receipt));
  return [
    element("h2", "Receipt of the last pass"),
    element("p", endLine(receipt)),
    element("p", "The agent said it was for:"),
    claim(receipt.goal),
    element("p", "The rest comes from Kavach's own record, and not from the agent."),
    ...receiptParts(receipt).map(({ title, lines }) => {
      const list = element("ul", "", ...(lines.length > 0 ? lines : ["None"]).map((line) => element("li", line)));
      return element("section", "", element("h3", title), list);
    }),
    element("p", "Locking clears this. A saved copy has no passwords or personal details, but it is an ordinary file, so an agent with a terminal could read it."),
    element("div", "", save, document.createTextNode(" "), close),
  ];
}
