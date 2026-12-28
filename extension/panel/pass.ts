// Shows the current pass, with "Stop now". After it has ended, the agent waits until you decide how it goes on.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import type { Pass } from "../worker/pass-rules.ts";
import { ask, timeToRead } from "./ask.ts";
import { claim, element, flowText } from "./element.ts";

const box = document.querySelector<HTMLElement>("#pass")!;
const timeLeft = element("p");
let shown = "";

export function showPass({ pass, stopped, vault }: PanelAnswer): void {
  if (pass) timeLeft.textContent = `Time left: ${wordsFor(pass.ends - Date.now())}`;
  const hasEnded = stopped && vault === "unlocked";
  const now = pass ? JSON.stringify(pass) : String(hasEnded);
  if (now === shown) return; // so that a button isn't replaced while you press it
  shown = now;
  box.hidden = !pass && !hasEnded;
  box.classList.toggle("running", pass !== undefined);
  box.replaceChildren(...(pass ? describe(pass) : hasEnded ? describeEnd() : []));
}

function describe(pass: Pass): HTMLElement[] {
  const { goal, sites, logins, details, forms, messages, startSites, withheld, flows } = pass;
  const unasked = [forms && "forms", messages && "messages"].filter(Boolean).join(" and ");
  return [
    element("h2", "The agent has a pass"),
    element("p", "The agent says it is for:"),
    claim(goal),
    element("p", `Sites: ${sites.join(", ")}`),
    ...(logins.length > 0 ? [element("p", `Logins: ${logins.join(", ")}`)] : []),
    ...(details.length > 0 ? [element("p", `Details: ${details.map((label) => `[${label}]`).join(", ")}`)] : []),
    ...withheld.map(({ label, site }) => element("p", `Asks before typing [${label}] on ${site}`)),
    ...flows.map((flow) => element("p", flowText(flow))),
    ...(unasked ? [element("p", `Sends ${unasked} without asking on: ${startSites.join(", ")}`)] : []),
    timeLeft,
    button("Stop now", { do: "stop_pass" }),
  ];
}

function describeEnd(): HTMLElement[] {
  const goOn = button("Continue without a pass", { do: "continue_without_pass" });
  goOn.disabled = true; // it stands where "Stop now" was, so a double click mustn't press it
  void timeToRead().then(() => (goOn.disabled = false));
  return [
    element("h2", "The pass has ended"),
    element("p", "The agent can't do anything now, except ask for a new pass. After “Stop now”, that goes for every new agent session too. Without a pass, it can open any site, and Kavach asks before each form."),
    goOn,
  ];
}

function button(text: string, request: PanelRequest): HTMLButtonElement {
  const made = element("button", text);
  made.addEventListener("click", async () => {
    made.disabled = true;
    try {
      showPass(await ask(request));
    } finally {
      made.disabled = false; // if it failed, you can press it again
    }
  });
  return made;
}

function wordsFor(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  return minutes >= 1 ? `${minutes} min` : "less than a minute";
}
