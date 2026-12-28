// Reads what a person can see in this document, in order: its text, images, links, buttons and fields.
import type { DocumentRead, FramePlace, RawItem, RawMark } from "../content-messages.ts";
import { formAround } from "./around.ts";
import { childrenOf, createLine, describe, isField, isInline, labelOf, numberOf, tidy, visibleText } from "./describe.ts";
import { canLogOut } from "./log-out.ts";
import { isLike, titleOfPage } from "./own.ts";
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
  let heading: RawMark["heading"]; // the one we are in now
  let lineHeading: RawMark["heading"]; // the one that the line of text we are collecting starts with

  const add = (item: RawItem, own: RawMark = {}) => {
    const mark = { ...own, ...(heading && { heading }) };
    items.push(mark.heading || mark.form ? { ...item, mark } : item);
  };

  // Text is collected until a new block starts, so that <b>pri</b>ya@example.com stays in one piece.
  const text = createLine();
  const endBlock = () => {
    const whole = tidy(text.read());
    if (whole !== "") add({ type: "text", text: whole }, { heading: lineHeading });
    text.clear();
    lineHeading = undefined;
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
      add({ type: "image", text: tidy(node.alt) });
    } else {
      const item = describe(node);
      if (item) {
        endBlock();
        add(item, { heading: headingInside(node), form: item.type === "link" ? undefined : formNumber(node) });
      }
      if (isField(node) || node instanceof HTMLSelectElement) return; // never read what is inside
      const around = heading;
      if (isLike(node, HEADING)) {
        if (!isInline(node)) endBlock(); // what comes before it isn't part of the heading
        // In the middle of a line it doesn't count. Splitting the line could hide half an address from the masking.
        if (tidy(text.read()) === "") heading = lineHeading = headingOf(node);
      }
      const edge = isInline(node) ? text.edge : endBlock;
      edge();
      const childText = withText && !item && !isLabelOfField(node);
      for (const child of childrenOf(node)) walk(child, childText);
      edge();
      heading = around;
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

// ---- For an outline ----

const HEADING = "h1, h2, h3, h4, h5, h6, [role=heading]";

function headingOf(element: Element): RawMark["heading"] {
  const level = element.getAttribute("aria-level") ?? /^H(\d)$/.exec(element.tagName)?.[1];
  return { localId: numberOf(element), level: Math.max(1, Math.trunc(Number(level)) || 2) }; // 2 is what browsers assume
}

/** For a link or button around a whole heading, as search results often have. */
function headingInside(element: Element): RawMark["heading"] {
  const heading = Array.from(element.querySelectorAll(HEADING)).find(isVisible);
  return heading && headingOf(heading);
}

function formNumber(element: Element): number | undefined {
  const form = formAround(element);
  return form ? numberOf(form) : undefined;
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
