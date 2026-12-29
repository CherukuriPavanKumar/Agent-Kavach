// Shows that it is your turn, where you really are, and the button that gives the agent control back.
import type { PanelAnswer } from "../panel-messages.ts";
import { act, ask, timeToRead } from "../panel/ask.ts";
import { card, type CardText } from "../panel/card.ts";
import { claim, element } from "../panel/element.ts";
import { announce } from "../panel/header.ts";
import type { Place } from "../worker/hand-over.ts";
import { keepFitting } from "./fit.ts";
import { mainButton, quiet, screen, sideButton } from "./screen.ts";

const NO_ADDRESS = "A page without a web address";

const box = document.querySelector<HTMLElement>("#turn")!;
const others = element("div"); // the other places, and a warning for each one without a saved login
others.className = "places";
const stop = sideButton("Stop now");
stop.addEventListener("click", () => void act({ do: "stop_pass" }));
let shown = "";
let shownPlaces = "";
keepFitting(box);

export function showTurn({ turn, turnRefused, vault, pass }: PanelAnswer): void {
  stop.hidden = !pass;
  const isRefused = turnRefused === true && vault === "unlocked";
  const now = turn ? turn.id : String(isRefused);
  if (now !== shown) { // so that a button isn't replaced while you press it
    shown = now;
    shownPlaces = "";
    box.hidden = !turn && !isRefused;
    box.className = turn ? "" : "box";
    box.replaceChildren(...(turn ? describeTurn(turn.reason) : isRefused ? describeRefusal() : []));
    if (turn) {
      announce("It is your turn. The agent asks you to take over.");
      box.scrollIntoView(); // you may have scrolled down
      box.querySelector("h2")!.focus({ preventScroll: true });
    }
  }
  if (turn && JSON.stringify(turn.places) !== shownPlaces) showPlaces(turn.places); // the page may send you on meanwhile
}

function showPlaces(places: Place[]): void {
  shownPlaces = JSON.stringify(places);
  const metal = card(cardText(places), "gold");
  metal.querySelector(".card-title")!.classList.add("place");
  box.querySelector(".card")!.replaceWith(metal);
  others.replaceChildren(...places.flatMap(({ site, hasLogin }, i) => {
    const name = element("p", site ?? NO_ADDRESS);
    name.className = "place";
    const warning = element("p", "Don't type a password here. You have no saved login for this site, so Kavach can't tell whether it is the right one.");
    warning.className = "problem";
    return [...(i > 0 ? [name] : []), ...(hasLogin ? [] : [warning])]; // the first one is on the card
  }));
}

function cardText(places: Place[]): CardText {
  const more = places.length - 1;
  return { label: "Your turn", title: places[0]?.site ?? NO_ADDRESS, about: `You are really here${more > 0 ? `, and on ${more} more ${more === 1 ? "page" : "pages"} below` : ""}` };
}

function describeTurn(reason: string): HTMLElement[] {
  const done = button(mainButton("Done"), () => ask({ do: "end_turn", isDone: true }));
  done.disabled = true; // so that a click meant for something else can't give control back
  void timeToRead().then(() => (done.disabled = false));
  return screen({
    card: cardText([]),
    heading: "The agent asks you to take over",
    content: [
      others, // a warning comes before the agent's words
      claim(reason),
      quiet("The agent wrote that. Kavach can't check it."),
      element("p", "Do it yourself in the Kavach tab. Until you press “Done”, the agent can't see or do anything there."),
      quiet("Kavach notices what you type there, only to hide it from the agent afterwards. It keeps no readable copy. It doesn't hide anything shorter than 4 letters or digits."),
    ],
    buttons: [done, button(sideButton("I won't do this"), () => ask({ do: "end_turn", isDone: false })), stop],
    note: "It stays your turn until you answer.",
  });
}

function describeRefusal(): HTMLElement[] {
  return [
    element("h3", "You refused to take over"),
    element("p", "The agent can't ask you for that again."),
    button(sideButton("Let the agent ask again"), () => ask({ do: "allow_turns" })),
  ];
}

function button(made: HTMLButtonElement, work: () => Promise<PanelAnswer>): HTMLButtonElement {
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
