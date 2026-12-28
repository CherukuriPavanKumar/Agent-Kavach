// Shows that it is your turn, where you really are, and the button that gives the agent control back.
import type { PanelAnswer } from "../panel-messages.ts";
import { ask, timeToRead } from "../panel/ask.ts";
import { claim, element } from "../panel/element.ts";
import type { Place } from "../worker/hand-over.ts";

const box = document.querySelector<HTMLElement>("#turn")!;
const places = element("div");
let shown = "";

export function showTurn({ turn, turnRefused, vault }: PanelAnswer): void {
  if (turn) places.replaceChildren(...turn.places.flatMap(describePlace)); // the page may send you on meanwhile
  const isRefused = turnRefused === true && vault === "unlocked";
  const now = turn ? turn.id : String(isRefused);
  if (now === shown) return; // so that a button isn't replaced while you press it
  shown = now;
  box.hidden = !turn && !isRefused;
  box.classList.toggle("running", turn !== undefined);
  box.replaceChildren(...(turn ? describeTurn(turn.reason) : isRefused ? describeRefusal() : []));
  if (turn) box.scrollIntoView();
}

function describePlace({ site, hasLogin }: Place): HTMLElement[] {
  const name = element("p", site ?? "A page without a web address");
  name.className = "place";
  if (hasLogin) return [name];
  const warning = element("p", "Don't type a password here. You have no saved login for this site, so Kavach can't tell whether it is the right one.");
  warning.className = "problem";
  return [name, warning];
}

function describeTurn(reason: string): HTMLElement[] {
  const done = button("Done", () => ask({ do: "end_turn", isDone: true }));
  done.disabled = true; // so that a click meant for something else can't give control back
  void timeToRead().then(() => (done.disabled = false));
  return [
    element("h2", "The agent asks you to take over"),
    element("p", "The agent says:"),
    claim(reason),
    element("p", "You are really on:"),
    places,
    element("p", "Do it yourself in the Kavach tab. Until you press “Done”, the agent can't see or do anything there."),
    element("p", "Kavach notices what you type there, only to hide it from the agent afterwards. It keeps no readable copy. It doesn't hide anything shorter than 4 letters or digits."),
    element("div", "", done, document.createTextNode(" "), button("I won't do this", () => ask({ do: "end_turn", isDone: false }))),
  ];
}

function describeRefusal(): HTMLElement[] {
  return [
    element("h2", "You refused to take over"),
    element("p", "The agent can't ask you for that again."),
    button("Let the agent ask again", () => ask({ do: "allow_turns" })),
  ];
}

function button(text: string, work: () => Promise<PanelAnswer>): HTMLButtonElement {
  const made = element("button", text);
  made.addEventListener("click", async () => {
    made.disabled = true;
    try {
      showTurn(await work());
    } finally {
      made.disabled = false; // if it failed, you can press it again
    }
  });
  return made;
}
