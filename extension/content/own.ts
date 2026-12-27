// Reads an element's own properties, whatever the page has called its fields.

/**
 * In a form with a field named "action", form.action gives that field instead of the form's address.
 * This always gives the real property. Use it for anything that can be a form.
 */
export function own<E extends Node, K extends keyof E>(node: E, name: K): E[K] {
  return node instanceof HTMLFormElement ? Reflect.get(HTMLFormElement.prototype, name, node) : node[name];
}

/** An image named "title" would hide document.title in the same way. */
export function titleOfPage(): string {
  return Reflect.get(Document.prototype, "title", document);
}

export function isLike(element: Element, selector: string): boolean {
  return own(element, "matches").call(element, selector);
}
