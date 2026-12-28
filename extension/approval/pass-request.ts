// The form in which you read, edit and approve the agent's request for a pass.
// A short summary comes first. What you can change is behind "Edit", and the buttons always stay in view.
// If the agent asks to send forms without asking, that choice is made with the buttons, so that you can't miss it.
import { MAX_PASS_MINUTES } from "../../shared/config.ts";
import type { PassTerms } from "../../shared/messages.ts";
import { ask, timeToRead } from "../panel/ask.ts";
import { claim, element, flowText } from "../panel/element.ts";
import { siteFrom } from "../worker/address.ts";
import type { Question } from "../worker/approvals.ts";
import { checkbox, group, isTicked, ticked } from "./checkbox.ts";
import { summaryLines } from "./pass-summary.ts";

const FORMS_RISK = "Kavach can miss a dangerous form that gives no sign of it, so allow forms only on sites you trust.";

export function passForm(id: string, question: Extract<Question, { kind: "pass" }>, onDone: () => void): HTMLFormElement {
  const { goal, wanted, values } = question;
  const asksForThis = (asked: boolean) => (asked ? " (the agent asks for this)" : "");

  const sites = wanted.sites.map((site) => checkbox(site, true, site));
  const newSite = input("text");
  newSite.placeholder = "https://";
  const logins = wanted.logins.map((name) => checkbox(name, true, name));
  const details = wanted.details.map((label) => checkbox(label, true, `${label}: ${values[label]}`));
  const flows = wanted.flows.map((flow) => ({ flow, box: checkbox("", true, flowText(flow)) }));
  // Never ticked for you, because this is where a pass asks less than Kavach otherwise would.
  const forms = checkbox("", false, "Send forms on these sites without asking"); // only shown if the agent doesn't ask for it
  const messages = checkbox("", false, `Send messages on these sites without asking${asksForThis(wanted.messages)}`);
  const minutes = input("number");
  Object.assign(minutes, { min: "1", max: String(MAX_PASS_MINUTES), required: true, value: String(wanted.minutes) });

  /** The pass as it would be if you approved it now. */
  function terms(sendForms = isTicked(forms)): PassTerms {
    const added = newSite.value.trim();
    return {
      sites: [...new Set([...ticked(sites), ...(added ? [siteFrom(added) ?? added] : [])])], // a wrong address is a problem to show
      logins: ticked(logins),
      details: ticked(details),
      flows: flows.filter(({ box }) => isTicked(box)).map(({ flow }) => flow),
      forms: sendForms,
      messages: isTicked(messages),
      minutes: Number(minutes.value),
    };
  }

  const summary = element("dl");
  const edit = element(
    "details", "",
    element("summary", "Edit"),
    group("Sites", ...sites, element("label", "Add a site ", newSite)),
    ...(logins.length > 0 ? [group("Logins", ...logins)] : []),
    ...(details.length > 0 ? [group("Details, which the agent sees only by name", ...details)] : []),
    ...(flows.length > 0 ? [group("Between sites", ...flows.map(({ box }) => box))] : []),
    group("Without asking", ...(wanted.forms ? [messages] : [forms, messages, element("p", FORMS_RISK)])),
    element("label", "Minutes ", minutes),
  );

  const approve = wanted.forms
    ? [
        answerButton("Approve, and don't ask about ordinary forms", () => ({ yes: true, terms: terms(true) })),
        answerButton("Approve, but ask me before every form", () => ({ yes: true, terms: terms(false) })),
      ]
    : [answerButton("Approve", () => ({ yes: true, terms: terms() }))];
  const refuse = answerButton("Refuse", () => ({ yes: false }));
  const problem = element("p");
  problem.className = "problem";
  problem.role = "alert";
  const actions = element("div", "", problem, ...[...approve, refuse].flatMap((button) => [button, document.createTextNode(" ")]));
  actions.className = "actions";

  const form = element(
    "form", "",
    element("h2", "The agent asks for a pass"),
    element("p", "The agent says it is for:"),
    claim(goal),
    element("p", "Kavach can't check that. What the pass allows is only this:"),
    summary,
    element("p", "Kavach always asks before anything it recognises as paying, deleting or changing security settings."),
    ...(wanted.forms ? [element("p", FORMS_RISK)] : []),
    edit,
    actions,
  );
  form.autocomplete = "off";

  let isRead = false;
  const update = () => {
    const now = terms();
    summary.replaceChildren(...summaryLines(now, wanted, values));
    for (const button of approve) button.disabled = !isRead || now.sites.length === 0;
  };
  update();
  void timeToRead().then(() => {
    isRead = true; // so that a click meant for something else can't approve
    update();
  });
  form.addEventListener("input", update);
  // Enter in a text box would otherwise approve the pass.
  form.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
  });
  form.addEventListener("submit", (event) => event.preventDefault()); // only the buttons answer
  return form;

  /** None of the buttons is the form's default, so that nothing is chosen for you. */
  function answerButton(text: string, answer: () => { yes: boolean; terms?: PassTerms }): HTMLButtonElement {
    const button = element("button", text);
    button.type = "button";
    button.addEventListener("click", async () => {
      problem.textContent = "";
      for (const one of [...approve, refuse]) one.disabled = true; // so that a double click doesn't answer twice
      try {
        await ask({ do: "answer", id, ...answer() });
        onDone();
      } catch (error) {
        problem.textContent = (error as Error).message;
        refuse.disabled = false;
        update();
      }
    });
    return button;
  }
}

function input(type: string): HTMLInputElement {
  const made = element("input");
  made.type = type;
  return made;
}
