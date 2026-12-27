// Decides whether a person could see something on the page, if need be by scrolling to it.
// This removes much hidden text, but not all: white text on white still counts as visible.

import { own } from "./own.ts";

type Box = { left: number; top: number; right: number; bottom: number };

export function isVisible(element: Element): boolean {
  return isRendered(element) && someBox(element.getClientRects(), getComputedStyle(element).position, parentOf(element));
}

export function isTextVisible(text: Text): boolean {
  const parent = parentOf(text);
  if (!parent || !isRendered(parent)) return false;
  const range = document.createRange();
  range.selectNodeContents(text);
  return someBox(range.getClientRects(), "static", parent); // its own parent can already cut it off
}

/** Covers display, visibility, opacity and closed <details>, on the element and around it. */
function isRendered(element: Element): boolean {
  return own(element, "checkVisibility").call(element, { opacityProperty: true, visibilityProperty: true });
}

function someBox(boxes: DOMRectList, position: string, around: Element | null): boolean {
  // Copied by name, because "..." finds nothing in the browser's own rectangles.
  const plain = Array.from(boxes, ({ left, top, right, bottom }) => ({ left, top, right, bottom }));
  return plain.some((box) => hasSize(box) && canBeReached(box, position, around));
}

/** Follows the box outwards, through everything that could cut it off. */
function canBeReached(box: Box, position: string, around: Element | null): boolean {
  for (let outer = around; outer && position !== "fixed"; outer = parentOf(outer)) {
    // The page's own scrolling is handled below.
    if (outer === document.body || outer === document.documentElement) break;
    const style = getComputedStyle(outer);
    // Something with an absolute position isn't cut off by a box that has no position itself.
    if (position === "absolute" && style.position === "static" && style.transform === "none") continue;
    position = style.position;

    const { left, top, right, bottom } = own(outer, "getBoundingClientRect").call(outer);
    if (style.overflowX !== "visible") {
      const horizontal = cut(box.left, box.right, left, right, style.overflowX, own(outer, "scrollLeft"));
      box = { ...box, left: horizontal.start, right: horizontal.end };
    }
    if (style.overflowY !== "visible") {
      const vertical = cut(box.top, box.bottom, top, bottom, style.overflowY, own(outer, "scrollTop"));
      box = { ...box, top: vertical.start, bottom: vertical.end };
    }
    if (!hasSize(box)) return false;
  }

  if (position === "fixed") {
    // It stays in place when the page scrolls, so it must be inside the window already.
    return box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight;
  }
  const page = document.documentElement;
  // A page written from right to left can also scroll to the left of where it starts.
  const leftEdge = getComputedStyle(page).direction === "rtl" ? page.clientWidth - page.scrollWidth : 0;
  if (box.right + scrollX <= leftEdge || box.bottom + scrollY <= 0) return false;
  const noSideways = [page, document.body].some((element) => element && /hidden|clip/.test(getComputedStyle(element).overflowX));
  return !noSideways || box.left + scrollX < innerWidth;
}

/** One direction of a box, as cut off by the box around it. */
function cut(start: number, end: number, outerStart: number, outerEnd: number, overflow: string, scrolled: number) {
  if (overflow === "hidden" || overflow === "clip") {
    return { start: Math.max(start, outerStart), end: Math.min(end, outerEnd) };
  }
  // It scrolls. Anything after its start can be scrolled into view, and then it is inside the outer box.
  const reachable = end + scrolled > outerStart;
  return reachable ? { start: outerStart, end: outerEnd } : { start: 0, end: 0 };
}

/** A box of one pixel is a common way to hide text from people but not from programs. */
function hasSize({ left, top, right, bottom }: Box): boolean {
  return right - left > 1 && bottom - top > 1;
}

/** The element around a node as it is shown, which can be outside the web component it was written in. */
function parentOf(node: Node): Element | null {
  const slot = own(node as Element | Text, "assignedSlot");
  if (slot) return slot;
  const parent = own(node, "parentNode");
  if (parent instanceof ShadowRoot) return parent.host;
  return parent instanceof Element ? parent : null;
}
