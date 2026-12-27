// The form in which you read, edit and approve the agent's request for a pass.
import { MAX_PASS_MINUTES } from "../../shared/config.ts";
import { ask, onSubmit, timeToRead } from "../panel/ask.ts";
import { claim, element } from "../panel/element.ts";
import type { Question } from "../worker/approvals.ts";

export function passForm(id: string, question: Extract<Question, { kind: "pass" }>, onDone: () => void): HTMLFormElement {
  const { goal, wanted, values } = question;
  const asksForThis = (asked: boolean) => (asked ? " (the agent asks for this)" : "");

  const sites = wanted.sites.map((site) => checkbox(site, true, site));
  const newSite = input("text");
  newSite.placeholder = "https://";
  const logins = wanted.logins.map((name) => checkbox(name, true, name));
  const details = wanted.details.map((label) => checkbox(label, true, `${label}: ${values[label]}`));
  // Never ticked for you, because this is where a pass asks less than Kavach otherwise would.
  const forms = checkbox("", false, `Send forms on these sites without asking${asksForThis(wanted.forms)}`);
  const messages = checkbox("", false, `Send messages on these sites without asking${asksForThis(wanted.messages)}`);
  const minutes = input("number");
  Object.assign(minutes, { min: "1", max: String(MAX_PASS_MINUTES), required: true, value: String(wanted.minutes) });

  const approve = element("button", "Approve");
  const refuse = element("button", "Refuse");
  refuse.type = "button";
  const problem = element("p");
  problem.className = "problem";
  problem.role = "alert";

  const form = element(
    "form", "",
    element("h2", "The agent asks for a pass"),
    element("p", "The agent says it is for:"),
    claim(goal),
    element("p", "Kavach can't check that. What the pass allows is only this:"),
    group("Sites", ...sites, element("label", "Add a site ", newSite)),
    ...(logins.length > 0 ? [group("Logins", ...logins)] : []),
    ...(details.length > 0 ? [group("Details, which the agent sees only by name", ...details)] : []),
    group("Without asking", forms, messages),
    element("label", "Minutes ", minutes),
    element(
      "p",
      "Kavach always asks before anything it recognises as paying, deleting or changing security settings. " +
        "It can miss a form that gives no sign of it, so allow forms only on sites you trust.",
    ),
    element("div", "", approve, document.createTextNode(" "), refuse),
    problem,
  );
  form.noValidate = true; // Kavach's own words say what is wrong
  form.autocomplete = "off";

  let isRead = false;
  const update = () => (approve.disabled = !isRead || (ticked(sites).length === 0 && newSite.value.trim() === ""));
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
  refuse.addEventListener("click", async () => {
    approve.disabled = refuse.disabled = true;
    await ask({ do: "answer", id, yes: false });
    onDone();
  });
  onSubmit(form, async () => {
    const terms = {
      sites: [...ticked(sites), newSite.value.trim()].filter((site) => site !== ""),
      logins: ticked(logins),
      details: ticked(details),
      forms: isTicked(forms),
      messages: isTicked(messages),
      minutes: Number(minutes.value),
    };
    await ask({ do: "answer", id, yes: true, terms });
    onDone();
  });
  return form;
}

function group(title: string, ...inside: Node[]): HTMLFieldSetElement {
  return element("fieldset", "", element("legend", title), ...inside);
}

function input(type: string): HTMLInputElement {
  const made = element("input");
  made.type = type;
  return made;
}

/** The value is what is approved. The text beside it is for you. */
function checkbox(value: string, isOn: boolean, text: string): HTMLLabelElement {
  const box = input("checkbox");
  box.value = value;
  box.checked = isOn;
  return element("label", "", box, document.createTextNode(` ${text}`));
}

function isTicked(label: HTMLLabelElement): boolean {
  return label.querySelector("input")!.checked;
}

function ticked(labels: HTMLLabelElement[]): string[] {
  return labels.filter(isTicked).map((label) => label.querySelector("input")!.value);
}
