// Makes room for what you have to read. If a screen doesn't fit, the card gets smaller. If that isn't enough,
// the note under the buttons scrolls with the text, and a line above the buttons says what you haven't seen yet.
import { belowText } from "./below.ts";

const main = document.querySelector<HTMLElement>("#view-now")!;

/** Call it once for a box with a card in it. */
export function keepFitting(box: HTMLElement): void {
  const isLonger = () => main.scrollHeight > main.clientHeight + 1;
  const showCue = () => {
    const cue = box.querySelector(".more");
    if (!cue) return;
    const text = box.classList.contains("long") ? whatIsBelow(box, box.querySelector(".actions")!.getBoundingClientRect().top) : "";
    if (cue.textContent !== text) cue.textContent = text;
  };
  const measure = () => {
    box.classList.remove("tight", "long");
    box.classList.toggle("tight", isLonger());
    box.classList.toggle("long", isLonger());
    showCue();
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(main);
  main.addEventListener("scroll", showCue, { passive: true });
  new MutationObserver(() => {
    const content = box.querySelector(".content");
    if (content) sizes.observe(content); // it measures at once, and again when you open "Edit"
  }).observe(box, { childList: true });
}

/** In words. Something that is only partly in view counts as not seen. */
function whatIsBelow(box: HTMLElement, edge: number): string {
  const seen: string[] = [];
  const hidden: string[] = [];
  for (const one of box.querySelectorAll<HTMLElement>("[data-kind], .content p, .claim, fieldset label, .foot > .quiet")) {
    if (!one.checkVisibility()) continue;
    const kind = one.dataset.kind ?? (one.localName === "label" ? "choice" : one.classList.contains("quiet") ? "note" : one.classList.contains("problem") ? "warning" : "text");
    (one.getBoundingClientRect().bottom > edge + 1 ? hidden : seen).push(kind);
  }
  return belowText(seen, hidden);
}
