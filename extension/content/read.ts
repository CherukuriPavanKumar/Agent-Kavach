// Reads what a person can see in this document, in order: its text, images, links, buttons and fields.
import type { DocumentRead, FramePlace, RawItem } from "../content-messages.ts";
import { childrenOf, createLine, describe, isField, isInline, labelOf, tidy, visibleText } from "./describe.ts";
import { canLogOut } from "./log-out.ts";
import { titleOfPage } from "./own.ts";
import { isTextVisible, isVisible } from "./visible.ts";

/** Gives null for a document that isn't a web page, such as a PDF. */
export async function readDocument(): Promise<DocumentRead | null> {
  if (document.readyState === "loading") {
    await new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
  }
  if (document.contentType === "application/pdf") return null;
  return {
    address: location.href,
    origin: self.origin,
    title: tidy(titleOfPage()),
    path: framePath(),
    items: document.body ? readItems(document.body) : [],
    canLogOut: canLogOut(),
  };
}

function readItems(body: Element): (RawItem | FramePlace)[] {
  const items: (RawItem | FramePlace)[] = [];

  // Text is collected until a new block starts, so that <b>pri</b>ya@example.com stays in one piece.
  const text = createLine();
  const endBlock = () => {
    const whole = tidy(text.read());
    if (whole !== "") items.push({ type: "text", text: whole });
    text.clear();
  };

  /** Without "withText", only the items inside are added, because their text is already in a label. */
  const walk = (node: Node, withText: boolean): void => {
    if (node instanceof Text) {
      if (withText && isTextVisible(node)) text.add(node.data);
      return;
    }
    if (!(node instanceof Element) || getComputedStyle(node).display === "none") return;

    if (node instanceof HTMLBRElement) {
      text.add(" "); // the lines of an address belong together
    } else if (node instanceof HTMLIFrameElement || node instanceof HTMLFrameElement) {
      endBlock();
      const index = frameIndex(window, node.contentWindow);
      if (index !== -1 && isVisible(node)) items.push({ type: "frame", index });
    } else if (node instanceof HTMLImageElement) {
      if (!withText || !tidy(node.alt) || !isVisible(node)) return;
      endBlock();
      items.push({ type: "image", text: tidy(node.alt) });
    } else {
      const item = describe(node);
      if (item) {
        endBlock();
        items.push(item);
      }
      if (isField(node) || node instanceof HTMLSelectElement) return; // never read what is inside
      const edge = isInline(node) ? text.edge : endBlock;
      edge();
      const childText = withText && !item && !isLabelOfField(node);
      for (const child of childrenOf(node)) walk(child, childText);
      edge();
    }
  };

  walk(body, true);
  endBlock();
  return items;
}

/** Whether this <label>'s text is already shown as the label of its field. */
function isLabelOfField(element: Element): boolean {
  if (!(element instanceof HTMLLabelElement) || !element.control) return false;
  return describe(element.control) !== null && labelOf(element.control).includes(visibleText(element));
}

// ---- Frames ----
// A page's script can't see into a frame from another site, but any window may count its parent's frames.
// So a frame can say which one it is, and the page can say where each one stands and whether it is visible.

function framePath(): number[] {
  const path: number[] = [];
  for (let frame: Window = window; frame !== frame.parent; frame = frame.parent) {
    path.unshift(frameIndex(frame.parent, frame));
  }
  return path;
}

/** The position of a frame in its parent, or -1 if it isn't listed, as inside a web component. */
function frameIndex(parent: Window, frame: Window | null): number {
  for (let i = 0; i < parent.length; i++) if (parent[i] === frame) return i;
  return -1;
}
