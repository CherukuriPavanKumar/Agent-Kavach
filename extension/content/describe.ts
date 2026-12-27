// Decides what an element is to the agent (a button, a field...), what it is called and what state it is in.
import { EDGE, type RawItem } from "../content-messages.ts";
import { isLike, own } from "./own.ts";
import { contentOf, matchesTyped } from "./typed.ts";
import { isTextVisible, isVisible } from "./visible.ts";

const BUTTON =
  "button, summary, input:is([type=submit], [type=button], [type=reset], [type=image]), " +
  "[role=button], [role=tab], [role=menuitem], [role=combobox]:not(input)";
const INPUT_BUTTON = "input:is([type=submit], [type=button], [type=reset], [type=image])";
const LINK = "a[href], area[href], [role=link]";
const CHECKBOX = "input:is([type=checkbox], [type=radio])";
const OWN_CHECKBOX = "[role=checkbox], [role=radio], [role=switch], [role=menuitemcheckbox], [role=menuitemradio]";
const FIELD = "input:not([type=hidden]), textarea, [role=textbox], [role=searchbox]";

const numbers = new WeakMap<Element, number>();
const elements = new Map<number, WeakRef<Element>>(); // weak, so that removed elements can be forgotten
let lastNumber = 0;

/** An element's own number. It keeps it for as long as it exists. */
export function numberOf(element: Element): number {
  if (!numbers.has(element)) {
    numbers.set(element, ++lastNumber);
    elements.set(lastNumber, new WeakRef(element));
  }
  return numbers.get(element)!;
}

/** The element with this number, or null if it is no longer on the page. */
export function elementOf(number: number): Element | null {
  const element = elements.get(number)?.deref();
  return element?.isConnected ? element : null;
}

/** Describes an element that can be used and seen. Gives null for anything else. */
export function describe(element: Element): RawItem | null {
  if (element instanceof HTMLFormElement) return null;
  const describeIt = kindOf(element);
  if (!describeIt || !isShown(element)) return null;
  const isDisabled = element.matches(":disabled, [aria-disabled=true]");
  return describeIt(numberOf(element), labelOf(element), isDisabled ? { disabled: true } : {});
}

type Describe = (localId: number, label: string, disabled: { disabled?: true }) => RawItem;

function kindOf(element: Element): Describe | null {
  if (element instanceof HTMLSelectElement) {
    const textOfOption = (option: HTMLOptionElement) => tidy(option.label);
    return (localId, label) => ({
      type: "choice",
      localId,
      label,
      selected: Array.from(element.selectedOptions, textOfOption).join(", "),
      options: Array.from(element.options, textOfOption),
    });
  }
  if (element.matches(CHECKBOX) || isOwnCheckbox(element)) {
    return (localId, label) => ({ type: "checkbox", localId, label, checked: isChecked(element) });
  }
  if (element.matches(BUTTON)) return (localId, label, disabled) => ({ type: "button", localId, label, ...disabled });
  if (element.matches(LINK)) return (localId, label, disabled) => ({ type: "link", localId, label, ...disabled });
  if (isField(element)) {
    // Only whether it is filled. What it contains must never be part of the item.
    const matches = matchesTyped(element);
    return (localId, label) => ({
      type: "field",
      localId,
      label,
      state: contentOf(element).trim() === "" ? "empty" : "filled",
      ...(matches !== undefined && { matchesTyped: matches }),
    });
  }
  return null;
}

/** A checkbox, radio button or switch that the site has made itself. One that would send a form is a button. */
export function isOwnCheckbox(element: Element): boolean {
  if (element instanceof HTMLButtonElement && element.form && element.type === "submit") return false;
  return element.matches(OWN_CHECKBOX) && !(element instanceof HTMLInputElement);
}

export function isChecked(element: Element): boolean {
  return element instanceof HTMLInputElement ? element.checked : element.getAttribute("aria-checked") === "true";
}

/** Whether what is inside this element was typed in, and so must not be read. */
export function isField(element: Element): boolean {
  return isLike(element, FIELD) || isEditable(element);
}

/** The outermost element of a text editor made without <input> or <textarea>. */
function isEditable(element: Element): boolean {
  if (!(element instanceof HTMLElement) || !own(element, "isContentEditable")) return false;
  const parent = own(element, "parentElement");
  return !parent || !own(parent, "isContentEditable");
}

function isShown(element: Element): boolean {
  if (isVisible(element)) return true;
  // Many sites hide the real checkbox and draw their own beside its label.
  if (element.matches(CHECKBOX)) return Array.from((element as HTMLInputElement).labels ?? []).some(isVisible);
  // A link can have no size of its own while the things inside it do.
  return !isField(element) && visibleText(element) !== "";
}

// ---- Labels ----

export function labelOf(element: Element): string {
  const sources = [
    () => element.getAttribute("aria-label"),
    () => element.ariaLabelledByElements?.map(allText).join(" "),
    () => labelElements(element).map(visibleText).join(" "),
    () => (element.matches(INPUT_BUTTON) ? buttonText(element as HTMLInputElement) : null),
    () => (isField(element) || element instanceof HTMLSelectElement ? null : visibleText(element)),
    () => element.getAttribute("alt"),
    () => element.getAttribute("placeholder") ?? element.getAttribute("aria-placeholder"),
    () => element.getAttribute("title"),
    // Text that only screen readers get is still better than no label.
    () => allText(element),
  ];
  for (const source of sources) {
    const label = tidy(source() ?? "");
    if (label !== "") return label;
  }
  return "";
}

function labelElements(element: Element): Element[] {
  return "labels" in element && element.labels instanceof NodeList ? (Array.from(element.labels) as Element[]) : [];
}

/** The words on an <input> button. These are its value, but nobody typed them. */
function buttonText(input: HTMLInputElement): string {
  return input.value || { submit: "Submit", reset: "Reset" }[input.type] || "";
}

/** The text a person can see inside an element, without what is typed into fields. */
export function visibleText(element: Element): string {
  return textIn(element, isTextVisible, isVisible);
}

/** Also the text that only screen readers get, but still nothing that is typed into fields. */
export function allText(element: Element): string {
  return isField(element) || element instanceof HTMLSelectElement ? "" : textIn(element, () => true, () => true);
}

function textIn(element: Element, showsText: (text: Text) => boolean, showsImage: (image: Element) => boolean): string {
  const text = createLine();
  const walk = (node: Node) => {
    if (node instanceof Text) {
      if (showsText(node)) text.add(node.data);
    } else if (node instanceof Element && !isField(node) && !isLike(node, "select, script, style")) {
      if (node instanceof HTMLImageElement && showsImage(node)) text.add(` ${node.alt} `);
      const edge = () => (isInline(node) ? text.edge() : text.add(" "));
      edge();
      childrenOf(node).forEach(walk);
      edge();
    }
  };
  childrenOf(element).forEach(walk);
  return tidy(text.read());
}

/** Puts texts together, and marks where the words of two elements touch. */
export function createLine() {
  let text = "";
  let atEdge = false;
  return {
    add(more: string): void {
      if (more === "") return;
      if (atEdge && /[\p{L}\p{N}]/u.test(text.slice(-1)) && /^[\p{L}\p{N}]/u.test(more)) text += EDGE;
      text += more;
      atEdge = false;
    },
    edge: () => void (atEdge = true),
    read: () => text,
    clear: () => void (text = ""),
  };
}

// ---- Shared by the reader ----

/** What is shown inside an element, also when it is a web component. */
export function childrenOf(element: Element): Node[] {
  if (element instanceof HTMLSlotElement && element.assignedNodes().length > 0) return element.assignedNodes();
  const inside = element instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(element) : null;
  return Array.from(inside ? inside.childNodes : own(element, "childNodes"));
}

/** Whether an element continues the line it is in, as <b> does, or starts its own block, as <p> does. */
export function isInline(element: Element): boolean {
  return !(element instanceof HTMLBRElement) && /^(inline|contents|ruby)/.test(getComputedStyle(element).display);
}

export function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Whether two descriptions of an element say exactly the same. */
export function isSame<T extends object>(now: T, expected: T): boolean {
  const written = (value: unknown) => JSON.stringify(value);
  return Object.entries(now).every(([name, value]) => written(value) === written(expected[name as keyof T]));
}
