// The metal card at the top of the Now tab. Gold waits for you, emerald is a pass that is on, and plain is neither.
import { element } from "./element.ts";
import { shield } from "./shield.ts";

/** "title" and "about" are plain text, shown in full however long they are. "label" is only ever Kavach's own words. */
export type CardText = { label: string; title: string; more?: string; about: string };
export type Metal = "gold" | "jade" | "plain";

export function card(text: CardText, metal: Metal): HTMLElement {
  const top = element("div", "", part("card-label", text.label), shield(metal === "jade"));
  top.className = "card-top";
  const made = element("div", "", top, part("card-title", text.title), ...(text.more ? [part("card-about", text.more)] : []), part("card-about", text.about));
  made.className = `card ${metal}`;
  return made;
}

/** The emerald card, poured over the gold one. Call it only when the pass is really on. */
export function pouredCard(text: CardText, goldText: CardText): HTMLElement {
  const jade = card(text, "jade");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return jade;
  const gold = card(goldText, "gold");
  gold.ariaHidden = "true"; // it is only there to be covered
  jade.classList.add("pour");
  jade.addEventListener("animationend", () => gold.remove(), { once: true });
  const both = element("div", "", gold, jade);
  both.className = "cards";
  return both;
}

function part(name: string, text: string): HTMLElement {
  const made = element("div", text);
  made.className = name;
  return made;
}
