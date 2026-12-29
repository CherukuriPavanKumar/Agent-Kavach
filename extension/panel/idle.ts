// The Now tab when nothing goes on: whether an agent is there, and what it may do without a pass.
import type { PanelAnswer } from "../panel-messages.ts";
import { isNextShown } from "./first-time.ts";
import type { State } from "./state.ts";

const box = document.querySelector<HTMLElement>("#idle")!;
const title = box.querySelector("h2")!;
const about = box.querySelector("p")!;
const firstLogin = box.querySelector<HTMLElement>("#first-login")!;

/** For when the worker hasn't answered yet, so there is nothing to show. */
export function showSilent(): void {
  box.hidden = false;
  title.textContent = "Kavach isn't answering";
  about.textContent = "It tries again every second. If this stays, reload Kavach on Chrome's extensions page.";
}

export function showIdle(answer: PanelAnswer, state: State, hasLogins: boolean): void {
  const { vault, pass, stopped, status, question, pairing, turn } = answer;
  box.hidden = isNextShown(answer) || state.name === "asking" || vault !== "unlocked" || Boolean(pass || stopped || question || pairing || turn);
  firstLogin.hidden = hasLogins;
  const isConnected = status === "connected";
  title.textContent = isConnected ? "No pass" : status === "waiting" ? "No agent connected" : "Not paired yet";
  about.textContent = isConnected
    ? "The agent is connected. Without a pass, it can open any site, and Kavach asks before each form."
    : status === "waiting"
      ? "Kavach waits for an agent to start. You don't need to do anything."
      : "Run Kavach's setup command in your own terminal, and keep this panel open.";
}
