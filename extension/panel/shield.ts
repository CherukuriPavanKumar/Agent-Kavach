// Draws the shield on the card: many thin ellipses, turned a little each time, as on a banknote.
const SVG = "http://www.w3.org/2000/svg";
const OUTLINE = "M100 6l84 30v66c0 52-34 84-84 102C50 186 16 154 16 102V36z";
const TICK = "M70 104l22 22 42-50";

let count = 0; // each drawing needs a name of its own for its outline

/** Only for decoration, so a screen reader skips it. The tick is for a pass that is on. */
export function shield(hasTick: boolean): SVGSVGElement {
  const id = `shield-${++count}`;
  const outline = (name: string) => draw("path", { d: OUTLINE, class: name });
  const clip = draw("clipPath", { id }, draw("path", { d: OUTLINE }));
  const lines = draw("g", { "clip-path": `url(#${id})` }, ellipses("light"), ellipses("dark"));
  const picture = draw("svg", { viewBox: "0 0 200 212", class: "shield", "aria-hidden": "true" }, clip, lines, outline("light"), outline("edge"));
  if (hasTick) picture.append(draw("path", { d: TICK, class: "tick" }));
  return picture;
}

/** The big shield above a screen that has no card. Every element with "data-shield" gets one, in "gold" or "plain". */
export function drawShields(): void {
  for (const box of document.querySelectorAll<HTMLElement>("[data-shield]")) box.replaceWith(bigShield(box.dataset.shield as "gold" | "plain"));
}

export function bigShield(name: "gold" | "plain"): HTMLElement {
  const id = `metal-${++count}`;
  const stops = [["0", "#f6e5bd"], ["0.35", "#cfaa64"], ["0.55", "#f0dbab"], ["1", "#a9803b"]] as const;
  const metal = draw("linearGradient", { id, x2: "1", y2: "1" }, ...stops.map(([offset, color]) => draw("stop", { offset, "stop-color": color })));
  const picture = shield(false);
  picture.prepend(metal, draw("path", { d: OUTLINE, class: "body", ...(name === "gold" ? { fill: `url(#${id})` } : {}) }));
  const box = document.createElement("div");
  box.className = `hero ${name}`;
  box.append(picture);
  return box;
}

/** The same pattern without a shield, for the corner of the receipt. */
export function rosette(): SVGSVGElement {
  const turns = Array.from({ length: 24 }, (_, i) => i * 7.5);
  const all = turns.map((turn) => draw("ellipse", { cx: "115", cy: "115", rx: "112", ry: "42", transform: `rotate(${turn} 115 115)` }));
  return draw("svg", { viewBox: "0 0 230 230", class: "rosette", "aria-hidden": "true" }, ...all);
}

function ellipses(name: string): SVGElement {
  const turns = Array.from({ length: 30 }, (_, i) => i * 6);
  const all = turns.map((turn) => draw("ellipse", { cx: "100", cy: "98", rx: "112", ry: "40", transform: `rotate(${turn} 100 98)` }));
  return draw("g", { class: name }, ...all);
}

function draw<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string>, ...inside: Node[]): SVGElementTagNameMap[K] {
  const made = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, value);
  made.append(...inside);
  return made;
}
