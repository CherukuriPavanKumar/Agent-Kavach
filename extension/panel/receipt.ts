// Shows the receipt of the pass that ended last, and saves a copy of it as a text file.
import type { PanelAnswer } from "../panel-messages.ts";
import { CANT_KNOW_TITLE, endWords, receiptHeading, receiptParts, receiptText, type Receipt, type ReceiptPart } from "../worker/receipt.ts";
import { act } from "./ask.ts";
import { download, today } from "./download.ts";
import { claim, element } from "./element.ts";
import { rosette } from "./shield.ts";

/** What you should see first. The rest comes after it, in the order of the copy. */
const FIRST = ["Stopped partway, so it may have happened", "Blocked", "Logins used", "Your details used", "What you were asked"];
/** Few words each, so the title and the lines stand side by side. */
const BESIDE = ["Logins used", "Your details used"];
/** The answer stands at the right. */
const ANSWERS = "What you were asked";

const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const box = document.querySelector<HTMLElement>("#receipt")!;
let shown: string | undefined;

export function showReceipt({ receipt, stopped }: PanelAnswer): void {
  const now = receipt && JSON.stringify([receipt, stopped]);
  if (now === shown) return; // so that a button isn't replaced while you press it
  shown = now;
  box.hidden = !receipt;
  box.replaceChildren(...(receipt ? describe(receipt, stopped) : []));
}

function describe(receipt: Receipt, isStopped: boolean): HTMLElement[] {
  const { goal, unasked, answers, blocked } = receipt;
  const add = (all: { times: number }[]) => all.reduce((sum, { times }) => sum + times, 0);
  const numbers = element("dl", "", number(unasked.length, "sent without asking"), number(add(answers), add(answers) === 1 ? "question" : "questions"), number(add(blocked), "blocked"));
  numbers.className = "numbers";

  const place = ({ title }: ReceiptPart) => (FIRST.includes(title) ? FIRST.indexOf(title) : FIRST.length);
  const parts = receiptParts(receipt)
    .filter(({ lines }) => lines.length > 0) // "Blocked" has its number above, also when it is 0
    .sort((a, b) => place(a) - place(b));
  const paper = element(
    "article", "",
    rosette(),
    small("Receipt"),
    element("h2", receiptHeading(receipt)),
    small(`${when.formatRange(receipt.started, receipt.ended)}. ${endWords[receipt.endedBy]}. From Kavach's own record.`),
    ...(isStopped ? [stoppedLine()] : []),
    numbers,
    ...parts.map((part) => (part.title === CANT_KNOW_TITLE ? folded(part) : section(part))),
    element("section", "", element("h3", "The agent said it was for"), claim(goal), small("Kavach can't check that.")),
    small("Locking clears this. A saved copy has no passwords or personal details, but it is an ordinary file, so an agent with a terminal could read it."),
  );
  paper.className = "paper";

  const save = element("button", "Save a copy");
  save.addEventListener("click", () => download(receiptText(receipt), `kavach-receipt-${today()}.txt`, "text/plain"));
  const close = element("button", "Close");
  close.addEventListener("click", () => void act({ do: "close_receipt" }));
  const actions = element("div", "", save, close);
  actions.className = "actions";
  const foot = element("div", "", actions);
  foot.className = "foot";
  return [paper, foot];
}

/** "Continue without a pass" isn't here but on the Now tab, so that nobody presses it by accident. */
function stoppedLine(): HTMLElement {
  const link = element("button", "Go to Now");
  link.type = "button";
  link.className = "link";
  link.dataset.view = "now";
  const line = element("p", "The agent is stopped. ", link);
  line.className = "stopped";
  return line;
}

function number(count: number, words: string): HTMLElement {
  return element("div", "", element("dt", words), element("dd", String(count)));
}

function section({ title, lines }: ReceiptPart): HTMLElement {
  const made = element("section", "", element("h3", title), list(lines));
  made.className = BESIDE.includes(title) ? "beside" : title === ANSWERS ? "answers" : "";
  return made;
}

function folded({ title, lines }: ReceiptPart): HTMLElement {
  return element("details", "", element("summary", title), list(lines));
}

function list(lines: ReceiptPart["lines"]): HTMLElement {
  return element("ul", "", ...lines.map(({ what, result, between }) => {
    if (result === undefined) return element("li", what);
    const middle = element("span", between ?? ": "); // not on show where the two stand apart, but a screen reader needs it
    middle.className = "between";
    return element("li", "", element("span", what), middle, element("span", result));
  }));
}

function small(text: string): HTMLElement {
  const made = element("p", text);
  made.className = "quiet";
  return made;
}
