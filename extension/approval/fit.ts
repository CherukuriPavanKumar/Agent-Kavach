// Makes room for what you have to read. If a screen doesn't fit, the card gets smaller. If that isn't enough,
// the note under the buttons scrolls with the text, and a line above the buttons says so while there is more to read.
const main = document.querySelector<HTMLElement>("#view-now")!;

/** Call it once for a box with a card in it. */
export function keepFitting(box: HTMLElement): void {
  const isLonger = () => main.scrollHeight > main.clientHeight + 1;
  const showCue = () => {
    const isAtEnd = main.scrollTop + main.clientHeight >= main.scrollHeight - 24;
    box.classList.toggle("has-more", isLonger() && !isAtEnd);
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
