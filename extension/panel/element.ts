// Makes one element with plain text in it. Text from a page or an agent can never become markup this way.

export function element<K extends keyof HTMLElementTagNameMap>(name: K, text = "", ...inside: Node[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(name);
  made.append(text, ...inside);
  return made;
}

/** The agent's own words, in quotes and in a box of their own, so that they can't pass as Kavach's. */
export function claim(text: string): HTMLElement {
  const quote = element("blockquote", `“${text}”`);
  quote.className = "claim";
  return quote;
}
