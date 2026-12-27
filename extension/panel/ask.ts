// How the panel's forms and buttons ask the worker for things.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";

/** Sends one request to the worker. Fails, with words for the user, if it couldn't be done. */
export async function ask(request: PanelRequest): Promise<PanelAnswer> {
  const answer: PanelAnswer = await chrome.runtime.sendMessage(request);
  if (answer.problem) throw new Error(answer.problem);
  return answer;
}

/** Makes a button that needs a second press, after asking "are you sure" in its own words. */
export function onSecondPress(button: HTMLButtonElement, question: string, work: () => Promise<unknown>): void {
  const label = button.textContent;
  button.addEventListener("click", async () => {
    const isSecond = button.textContent === question;
    button.textContent = isSecond ? label : question;
    if (isSecond) await work();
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
