// How every question looks: the card, a heading, what you need to know, and the buttons, which stay in view below it.
import { card, type CardText } from "../panel/card.ts";
import { element } from "../panel/element.ts";

type Screen = { card: CardText; heading: string; content: Node[]; buttons: Node[]; note: string };

export function screen({ card: text, heading, content, buttons, note }: Screen): HTMLElement[] {
  const title = element("h2", heading);
  title.tabIndex = -1; // a new question puts the focus here, so that it is on no button
  const body = element("div", "", title, ...content);
  body.className = "content";
  const more = element("p");
  more.className = "more"; // fit.ts writes in it what is still out of view
  more.ariaHidden = "true"; // a screen reader reads everything anyway
  const actions = element("div", "", more, ...buttons);
  actions.className = "actions";
  const foot = element("div", "", actions, quiet(note));
  foot.className = "foot";
  return [card(text, "gold"), body, foot];
}

/** Smaller and softer text. */
export function quiet(text: string): HTMLElement {
  const made = element("p", text);
  made.className = "quiet";
  return made;
}

/** One of the off-white buttons. Those that answer the same question all look the same. "small" explains it on a second line. */
export function mainButton(text: string, small = ""): HTMLButtonElement {
  const made = element("button", "", element("span", text), ...(small ? [document.createTextNode(" "), element("small", small)] : []));
  made.type = "button";
  made.className = "main";
  return made;
}

export function sideButton(text: string): HTMLButtonElement {
  const made = element("button", text);
  made.type = "button";
  return made;
}
