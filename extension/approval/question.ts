// Shows a question with its Yes and No buttons. Used by the side panel and by the small window.
import type { OpenQuestion, Question } from "../worker/approvals.ts";
import type { AskReason } from "../worker/click-rules.ts";
import { ask } from "../panel/ask.ts";
import { element } from "../panel/element.ts";
import { passForm } from "./pass-request.ts";

/** So that a click or key press meant for something else can't say yes. */
const YES_AFTER_MS = 500;

const reasons: Record<AskReason, string> = {
  risky_word: "This may send, change or delete something.",
  submits_form: "This sends a form.",
  no_label: "Kavach can't read what this button is for.",
  message: "This may send a message.",
  paying: "This looks like paying.",
  deleting: "This looks like deleting something.",
  security: "This looks like changing something about security, such as a password.",
};

const box = document.querySelector<HTMLElement>("#question")!;
let shown: string | undefined; // the question's ID

export function showQuestion(open: OpenQuestion | undefined): void {
  if (open?.id === shown) return;
  shown = open?.id;
  box.hidden = !open;
  if (!open) return box.replaceChildren();
  const { id, question } = open;
  if (question.kind === "pass") box.replaceChildren(passForm(id, question, () => showQuestion(undefined)));
  else box.replaceChildren(...describe(question), buttons(id));
}

function describe(question: Exclude<Question, { kind: "pass" }>): HTMLElement[] {
  if (question.kind === "widen") return describeWiden(question);
  if (question.kind === "details") {
    return [
      element("h2", "Let the agent type these here?"),
      ...question.values.map(({ label, value }) => element("p", `[${label}]: ${value}`)),
      element("p", `On ${question.site}`),
      element("p", "This site hasn't had them from Kavach before. The agent sees only the names in brackets."),
    ];
  }
  // The label comes from the page, so it is shown as a quote and can't pass as Kavach's own words.
  return [
    element("h2", question.by === "click" ? "Let the agent click this?" : "Let the agent press Enter here?"),
    element("blockquote", `“${question.label}”`),
    element("p", `${question.inSandbox ? "In a frame without a site of its own, on" : "On"} ${question.site}`),
    ...(question.sendsTo ? [element("p", `It sends it to ${question.sendsTo}, which is another site.`)] : []),
    element("p", `${reasons[question.why]} The words in quotes come from the website.`),
  ];
}

/** Only what would be added. The names come from your vault, and the sites are plain addresses. */
function describeWiden({ add, values, mayType }: Extract<Question, { kind: "widen" }>): HTMLElement[] {
  const { sites = [], logins = [], details = [] } = add;
  const lines = [
    ...sites.map((site) => `Site: ${site}`),
    ...logins.map((name) => `Login: ${name}`),
    ...details.map((label) => `Detail: [${label}], which is ${values[label]}`),
  ];
  const typed = mayType.length > 0 ? `, and type ${mayType.map((label) => `[${label}]`).join(", ")} there` : "";
  return [
    element("h2", "Add this to the pass?"),
    ...lines.map((line) => element("p", line)),
    ...(sites.length > 0 ? [element("p", `The agent may then use this site${typed}. Sending forms and messages there still asks you.`)] : []),
    ...(details.length > 0 ? [element("p", "The agent may then type this detail on every site in the pass. It sees only the name in brackets.")] : []),
  ];
}

function buttons(id: string): HTMLElement {
  const answer = async (yes: boolean) => {
    yesButton.disabled = noButton.disabled = true;
    await ask({ do: "answer", id, yes });
    showQuestion(undefined);
  };
  const yesButton = element("button", "Yes");
  const noButton = element("button", "No");
  yesButton.disabled = true;
  setTimeout(() => (yesButton.disabled = false), YES_AFTER_MS);
  yesButton.addEventListener("click", () => void answer(true));
  noButton.addEventListener("click", () => void answer(false));
  const row = element("div", "");
  row.append(yesButton, " ", noButton);
  return row;
}
