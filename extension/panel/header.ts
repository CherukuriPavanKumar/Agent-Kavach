// The top line of the panel and of the small window: what Kavach is doing now, in words and in the page's glow.
import type { State } from "./state.ts";

const words = document.querySelector<HTMLElement>("#state")!; // a screen reader says it when it changes
const trouble = document.querySelector<HTMLElement>("#trouble")!;
const announcement = document.querySelector<HTMLElement>("#announce")!;

export function showState(state: State): void {
  document.body.dataset.state = state.name;
  if (words.textContent !== state.words) words.textContent = state.words;
}

/** Says on every screen that the worker doesn't answer. */
export function showTrouble(isSilent: boolean): void {
  trouble.hidden = !isSilent;
}

/** Has a screen reader say this at once. Only for Kavach's own words. */
export function announce(text: string): void {
  announcement.textContent = text;
}
