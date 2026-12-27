// Shows the windows you opened from a Kavach tab, such as one for signing in. They are yours until you release them.
import type { PanelAnswer } from "../panel-messages.ts";
import { ask, timeToRead } from "./ask.ts";

type Held = NonNullable<PanelAnswer["held"]>;

const box = document.querySelector<HTMLElement>("#held")!;
const list = box.querySelector("ul")!;
let shown = "[]";

export function showHeld(held: Held): void {
  if (JSON.stringify(held) === shown) return; // so that a button isn't replaced while you press it
  shown = JSON.stringify(held);
  box.hidden = held.length === 0;
  list.replaceChildren(...held.map(row));
}

function row({ id, site }: Held[number]): HTMLElement {
  const item = document.createElement("li");
  const release = (text: string, forAgent: boolean) => {
    const button = document.createElement("button");
    button.textContent = text;
    button.addEventListener("click", async () => {
      item.querySelectorAll("button").forEach((one) => (one.disabled = true));
      showHeld((await ask({ do: "release_tab", id, forAgent })).held ?? []);
    });
    return button;
  };
  const done = release("Done", true);
  done.disabled = true; // so that a click meant for something else can't give the window away
  void timeToRead().then(() => (done.disabled = false));
  item.append(site ?? "A window without a web page", document.createElement("br"), done, release("Keep it private", false));
  return item;
}
