// Remembers text that the agent typed itself, so Kavach can say whether it is still there.
// Personal values are never remembered here.

const typed = new WeakMap<Element, string>();

export function rememberTyped(element: Element): void {
  typed.set(element, contentOf(element));
}

export function forgetTyped(element: Element): void {
  typed.delete(element);
}

/** Undefined if the agent typed nothing here. Never says anything about a password field. */
export function matchesTyped(element: Element): boolean | undefined {
  if (!typed.has(element) || element.matches("input[type=password]")) return undefined;
  return typed.get(element) === contentOf(element);
}

/** What a field contains. This must never become part of what the agent gets. */
export function contentOf(element: Element): string {
  return "value" in element ? String(element.value) : (element.textContent ?? "");
}
