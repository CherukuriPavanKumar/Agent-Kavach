// How the panel's forms and buttons ask the worker for things.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";

/** Sends one request to the worker. Fails, with words for the user, if it couldn't be done. */
export async function ask(request: PanelRequest): Promise<PanelAnswer> {
  const answer: PanelAnswer = await chrome.runtime.sendMessage(request);
  if (answer.problem) throw new Error(answer.problem);
  return answer;
}

let redraw: (answer: PanelAnswer) => void = () => {};

/** Says how this page shows an answer. Call it once. */
export function onAnswer(show: (answer: PanelAnswer) => void): void {
  redraw = show;
}

/** Sends one request, and shows how things are after it. */
export async function act(request: PanelRequest): Promise<void> {
  redraw(await ask(request));
}

const SURE_AFTER_MS = 800;

/** Wait for this after a question appears, so that a double click can't answer it before it is read. */
export function timeToRead(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, SURE_AFTER_MS));
}

/** Makes a button that needs a second press, after asking "are you sure" in its own words. */
export function onSecondPress(button: HTMLButtonElement, question: string, work: () => Promise<unknown>): void {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    const isSecond = button.textContent === question;
    button.textContent = isSecond ? label : question;
    if (isSecond) return void (await work());
    button.disabled = true;
    await timeToRead();
    button.disabled = false;
    button.focus(); // turning it off took the focus away
  });
}

/** Where a form shows what went wrong. */
export function problemOf(form: HTMLFormElement): HTMLElement {
  return form.querySelector<HTMLElement>(".problem")!;
}

/** Runs the work when the form is submitted, and shows any problem inside the form. */
export function onSubmit(form: HTMLFormElement, work: (fields: FormData) => Promise<void>): void {
  const problem = problemOf(form);
  const button = form.querySelector<HTMLButtonElement>("button:not([type])")!;
  form.addEventListener("submit", async (event) => {
    event.preventDefault(); // the browser would otherwise reload the panel
    problem.textContent = "";
    button.disabled = true; // so a double click doesn't submit twice
    try {
      await work(new FormData(form));
    } catch (error) {
      problem.textContent = (error as Error).message;
    }
    button.disabled = false;
  });
  form.addEventListener("reset", () => (problem.textContent = ""));
}
