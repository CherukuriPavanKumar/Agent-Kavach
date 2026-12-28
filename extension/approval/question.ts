// Shows a question with its Yes and No buttons. Used by the side panel and by the small window.
import type { OpenQuestion, Question } from "../worker/approvals.ts";
import type { AskReason } from "../worker/click-rules.ts";
import type { Spot } from "../worker/pass-rules.ts";
import { ask } from "../panel/ask.ts";
import { claim, element, siteName } from "../panel/element.ts";
import { passForm } from "./pass-request.ts";
import { widenForm } from "./widen.ts";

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

const ALLOW_FORMS =
  "“Don't ask again” is for ordinary forms on the sites you approved at the start. It also sends this one. " +
  "Kavach still asks before messages, forms in frames, and anything it recognises as paying, deleting or changing security settings. " +
  "It can miss a dangerous form that gives no sign of it.";

const box = document.querySelector<HTMLElement>("#question")!;
let shown: string | undefined; // the question's ID

export function showQuestion(open: OpenQuestion | undefined): void {
  if (open?.id === shown) return;
  shown = open?.id;
  box.hidden = !open;
  box.replaceChildren(...(open ? contentOf(open) : []));
  if (open) box.scrollIntoView(); // you may have scrolled down in the panel
}

function contentOf({ id, question }: OpenQuestion): HTMLElement[] {
  if (question.kind === "pass") return [passForm(id, question, () => showQuestion(undefined))];
  if (question.kind === "widen") {
    const { parts, spots } = widenForm(question);
    return [...parts, buttons(id, { spots })];
  }
  if (question.kind === "border") return [...describeBorder(question), buttons(id, question.canAllow ? { forPass: "Allow for this pass" } : { once: true })];
  const canAllow = question.kind === "click" && question.canAllow;
  return [...describe(question), buttons(id, canAllow ? { forPass: "Don't ask again for ordinary forms in this pass" } : {})];
}

function describe(question: Exclude<Question, { kind: "pass" | "widen" | "border" }>): HTMLElement[] {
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
    ...(question.canAllow ? [element("p", ALLOW_FORMS)] : []),
  ];
}

function describeBorder({ isLink, texts, to, crossing, canAllow }: Extract<Question, { kind: "border" }>): HTMLElement[] {
  const { copiedFrom, maybeFrom } = crossing;
  const names = (sites: string[]) => sites.map(siteName).join(", ");
  return [
    element("h2", "Let this text go to another site?"),
    element("p", isLink ? "This link may have something in it that the agent wrote:" : "The agent wrote:"),
    ...texts.map(claim),
    element("p", `It would go to: ${names(to)}`),
    ...(copiedFrom.length > 0 ? [element("p", `Some of it is copied from: ${names(copiedFrom)}`)] : []),
    ...(maybeFrom.length > 0 ? [element("p", `It may have something private from: ${names(maybeFrom)}`)] : []),
    ...(canAllow ? [element("p", "“Allow for this pass” means that any text may go that way until the pass ends.")] : []),
  ];
}

type Choices = {
  spots?: () => Spot[]; // for a question that adds a site: which details you left ticked there
  once?: boolean; // says that a yes counts only now
  forPass?: string; // the button that allows it for the rest of the pass
};

function buttons(id: string, { spots, once, forPass }: Choices = {}): HTMLElement {
  const make = (text: string, given: { yes: boolean; forPass?: boolean }) => {
    const button = element("button", text);
    button.addEventListener("click", async () => {
      for (const one of all) one.disabled = true;
      await ask({ do: "answer", id, ...given, spots: spots?.() });
      showQuestion(undefined);
    });
    return button;
  };
  const yes = [make(once || forPass ? "Yes, this once" : "Yes", { yes: true })];
  if (forPass) yes.push(make(forPass, { yes: true, forPass: true }));
  const all = [...yes, make("No", { yes: false })];
  for (const one of yes) one.disabled = true;
  setTimeout(() => yes.forEach((one) => (one.disabled = false)), YES_AFTER_MS);
  const row = element("div", "");
  row.append(...all.flatMap((one) => [one, " "]));
  return row;
}
