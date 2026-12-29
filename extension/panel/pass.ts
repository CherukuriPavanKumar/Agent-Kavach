// Shows the current pass, with "Stop now". After it has ended, the agent waits until you decide how it goes on.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import { cardLines, fitsOnCard } from "../approval/card-lines.ts";
import { keepFitting } from "../approval/fit.ts";
import { mainButton } from "../approval/screen.ts";
import type { Pass } from "../worker/pass-rules.ts";
import { activityList, showActivity } from "./activity.ts";
import { act, timeToRead } from "./ask.ts";
import { card, pouredCard, type CardText } from "./card.ts";
import { claim, element, flowText } from "./element.ts";
import { bigShield } from "./shield.ts";
import type { State } from "./state.ts";

const box = document.querySelector<HTMLElement>("#pass")!;
keepFitting(box);
let shown = "";
let shownPass: string | undefined; // its ID
let wasAsked = false; // whether a gold card stood here before this pass

/** Emerald is only for a state that is "working". A pass that goes on in any other state gets a plain card. */
export function showPass({ pass, stopped, vault, receipt, question }: PanelAnswer, state: State): void {
  const hasEnded = stopped && !pass && vault === "unlocked";
  const isWorking = state.name === "working";
  const now = pass ? JSON.stringify([pass, isWorking || state.words]) : hasEnded ? `ended ${receipt !== undefined}` : "";
  if (now !== shown) {
    shown = now;
    box.hidden = !pass && !hasEnded;
    box.replaceChildren(...(pass ? describe(pass, state, wasAsked && pass.id !== shownPass) : hasEnded ? describeEnd(receipt !== undefined) : []));
    shownPass = pass?.id;
  }
  // After "Approve" there can be a moment without the question and without the pass, which doesn't count.
  if (question || pass) wasAsked = question?.question.kind === "pass";
  if (pass) box.querySelector(".jade .card-label, .plain .card-label")!.textContent = timeLeft(pass);
}

function describe(pass: Pass, state: State, isNew: boolean): HTMLElement[] {
  const isWorking = state.name === "working";
  const lines = cardLines(pass);
  const text: CardText = { label: timeLeft(pass), ...lines };
  const goldText: CardText = { label: `Pass for ${pass.minutes} min`, ...lines };
  const row = element("div", "", element("h2", isWorking ? "Protected" : "Waiting"), button(mainButton("Stop now"), { do: "stop_pass" }));
  row.className = "heading-row";
  showActivity(pass.started);
  const content = element("div", "", row, ...(isWorking || state.words === "Not answering" ? [] : [element("p", whyWaiting(state))]), activityList, allowed(pass));
  content.className = "content";
  return [isWorking && isNew ? pouredCard(text, goldText) : card(text, isWorking ? "jade" : "plain"), content];
}

function whyWaiting({ words }: State): string {
  if (words === "Your turn" || words === "Needs your answer") return "The agent waits for you. The pass goes on until its time is up.";
  return "No agent is connected now. The pass goes on until its time is up.";
}

/** Everything the pass allows. It is open if the card can't show all the names. */
function allowed(pass: Pass): HTMLElement {
  const { goal, sites, logins, details, forms, messages, startSites, withheld, flows } = pass;
  const unasked = [forms && "forms", messages && "messages"].filter(Boolean).join(" and ");
  const made = element(
    "details", "",
    element("summary", "What this pass allows"),
    element("p", `Sites: ${sites.join(", ")}`),
    ...(logins.length > 0 ? [element("p", `Logins: ${logins.join(", ")}`)] : []),
    ...(details.length > 0 ? [element("p", `Details: ${details.map((label) => `[${label}]`).join(", ")}`)] : []),
    ...withheld.map(({ label, site }) => element("p", `Asks before typing [${label}] on ${site}`)),
    ...flows.map((flow) => element("p", flowText(flow))),
    ...(unasked ? [element("p", `Sends ${unasked} without asking on: ${startSites.join(", ")}`)] : []),
    element("p", "The agent wrote that it is for this. Kavach can't check it:"),
    claim(goal),
  );
  const names = { ...pass, forms: false, messages: false };
  made.open = !fitsOnCard(names, names) || withheld.length > 0;
  return made;
}

function describeEnd(hasReceipt: boolean): HTMLElement[] {
  const goOn = button(mainButton("Continue without a pass"), { do: "continue_without_pass" });
  goOn.disabled = true; // it stands near where "Stop now" was, so a double click mustn't press it
  void timeToRead().then(() => (goOn.disabled = false));
  const see = element("button", "See the receipt");
  see.type = "button";
  see.dataset.view = "record";
  const content = element(
    "div", "",
    element("h2", "The pass has ended"),
    element("p", "The agent can't do anything now, except ask for a new pass. After “Stop now”, that goes for every new agent session too. Without a pass, it can open any site, and Kavach asks before each form."),
  );
  content.className = "content";
  const actions = element("div", "", goOn, ...(hasReceipt ? [see] : []));
  actions.className = "actions";
  const foot = element("div", "", actions);
  foot.className = "foot";
  return [bigShield("plain"), content, foot];
}

function button(made: HTMLButtonElement, request: PanelRequest): HTMLButtonElement {
  made.addEventListener("click", async () => {
    made.disabled = true;
    try {
      await act(request);
    } finally {
      made.disabled = false; // if it failed, you can press it again
    }
  });
  return made;
}

function timeLeft({ ends }: Pass): string {
  const minutes = Math.floor((ends - Date.now()) / 60_000);
  return `Pass, ${minutes >= 1 ? `${minutes} min` : "less than a minute"} left`;
}
