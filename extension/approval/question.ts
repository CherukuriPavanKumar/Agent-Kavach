// Shows a question with its Yes and No buttons. Used by the side panel and by the small window.
import type { OpenQuestion, Question } from "../worker/approvals.ts";
import type { AskReason } from "../worker/click-rules.ts";
import type { Spot } from "../worker/pass-rules.ts";
import { asClaim } from "../worker/pass-terms.ts";
import { act, ask } from "../panel/ask.ts";
import { claim, element, siteName } from "../panel/element.ts";
import { announce } from "../panel/header.ts";
import { keepFitting } from "./fit.ts";
import { passForm } from "./pass-request.ts";
import { mainButton, quiet, screen, sideButton } from "./screen.ts";
import { widenForm } from "./widen.ts";

/** So that a click or key press meant for something else can't say yes. */
const YES_AFTER_MS = 500;
/** The words on a button that fit in the heading. Longer ones stand below it, in full. */
const SHORT_LABEL = 30;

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
keepFitting(box);

/** "hasPass" is whether a pass is on, so that "Stop now" stops something. */
export function showQuestion(open: OpenQuestion | undefined, hasPass: boolean): void {
  if (open?.id === shown) return;
  shown = open?.id;
  box.hidden = !open;
  box.replaceChildren(...(open ? contentOf(open, hasPass) : []));
  announce(open ? (open.question.kind === "pass" ? "Kavach needs your answer. An agent asks for a pass." : "Kavach needs your answer to a question.") : "");
  if (!open) return;
  box.scrollIntoView(); // you may have scrolled down
  box.querySelector("h2")!.focus(); // so that the keyboard starts here, and on no button
}

function contentOf({ id, question }: OpenQuestion, hasPass: boolean): HTMLElement[] {
  switch (question.kind) {
    case "pass":
      return [passForm(id, question)];
    case "widen": {
      const { card, parts, spots } = widenForm(question);
      return screen({ card, heading: "Add this to the pass?", content: parts, ...answers(id, hasPass, { yes: "Yes", spots }) });
    }
    case "border":
      return borderScreen(id, question, hasPass);
    case "details":
      return screen({
        card: { label: "Question", title: question.values.map(({ label }) => `[${label}]`).join(", "), about: question.site },
        heading: "Let the agent type these here?",
        content: [
          ...question.values.map(({ label, value }) => element("p", `[${label}]: ${value}`)),
          element("p", `On ${question.site}`),
          quiet("This site hasn't had them from Kavach before. The agent sees only the names in brackets."),
        ],
        ...answers(id, hasPass, { yes: "Yes" }), // Kavach remembers it for this site
      });
    case "click":
      return clickScreen(id, question, hasPass);
  }
}

function clickScreen(id: string, question: Extract<Question, { kind: "click" }>, hasPass: boolean): HTMLElement[] {
  // The label comes from the page, so it is always in quotes that it can't end, and never passes as Kavach's own words.
  const label = asClaim(question.label);
  const quoted = `“${label}”`;
  const isShort = label !== "" && label.length <= SHORT_LABEL;
  const isClick = question.by === "click";
  return screen({
    card: { label: "Question", title: isShort ? quoted : isClick ? "A button on this site" : "Enter on this site", about: question.site },
    heading: !isClick ? "Let the agent press Enter here?" : isShort ? `Let the agent press ${quoted}?` : "Let the agent press this?",
    content: [
      ...(isShort && isClick ? [] : [claim(label)]),
      element("p", `${reasons[question.why]}${hasPass ? " Your pass doesn't cover that, so it's your call." : ""}`),
      ...(question.inSandbox ? [element("p", `It is in a frame without a site of its own, on ${question.site}`)] : []),
      ...(question.sendsTo ? [element("p", `It sends it to ${question.sendsTo}, which is another site.`)] : []),
      quiet("The words in quotes come from the website. Kavach can't check them."),
      ...(question.canAllow ? [quiet(ALLOW_FORMS)] : []),
    ],
    ...answers(id, hasPass, question.canAllow ? { forPass: "Don't ask again for ordinary forms in this pass" } : {}),
  });
}

function borderScreen(id: string, question: Extract<Question, { kind: "border" }>, hasPass: boolean): HTMLElement[] {
  const { isLink, texts, to, crossing, canAllow } = question;
  const { copiedFrom, maybeFrom } = crossing;
  const names = (sites: string[]) => sites.map(siteName).join(", ");
  return screen({
    card: { label: "Text to another site", title: to.map(siteName)[0] ?? "", more: to.length > 1 ? `and ${to.length - 1} more` : "", about: "would get text from the agent" },
    heading: "Let this text go to another site?",
    content: [
      element("p", isLink ? "This link may have something in it that the agent wrote:" : "The agent wrote:"),
      ...texts.map(claim),
      element("p", `It would go to: ${names(to)}`),
      ...(copiedFrom.length > 0 ? [element("p", `Some of it is copied from: ${names(copiedFrom)}`)] : []),
      ...(maybeFrom.length > 0 ? [element("p", `It may have something private from: ${names(maybeFrom)}`)] : []),
      ...(canAllow ? [quiet("“Allow for this pass” means that any text may go that way until the pass ends.")] : []),
    ],
    ...answers(id, hasPass, canAllow ? { forPass: "Allow for this pass" } : {}),
  });
}

type Choices = {
  yes?: string; // for a yes that counts for more than this one time
  spots?: () => Spot[]; // for a question that adds a site: which details you left ticked there
  forPass?: string; // the button that allows it for the rest of the pass
};

/** Yes and No look the same, and neither is chosen for you. */
function answers(id: string, hasPass: boolean, { yes: yesText = "Yes, this once", spots, forPass }: Choices = {}): { buttons: HTMLButtonElement[]; note: string } {
  const answer = (button: HTMLButtonElement, given: { yes: boolean; forPass?: boolean }) => {
    button.addEventListener("click", async () => {
      for (const one of all) one.disabled = true;
      await ask({ do: "answer", id, ...given, spots: spots?.() });
      await act({ do: "status" });
    });
    return button;
  };
  const yes = [answer(mainButton(yesText), { yes: true })];
  const no = answer(mainButton("No"), { yes: false });
  if (forPass) yes.push(answer(sideButton(forPass), { yes: true, forPass: true }));
  const all = [yes[0]!, no, ...yes.slice(1)];
  for (const one of yes) one.disabled = true;
  setTimeout(() => yes.forEach((one) => (one.disabled = false)), YES_AFTER_MS);

  const stop = sideButton("Stop now");
  stop.addEventListener("click", () => void act({ do: "stop_pass" })); // it also takes the question away
  return { buttons: [...all, ...(hasPass ? [stop] : [])], note: "No answer in 90 seconds counts as no." };
}
