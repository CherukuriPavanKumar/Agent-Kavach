// Finds the web addresses in a text, and cuts them after each dot, so that a long one breaks there and not at a hyphen.

/** The text in its order: a string is ordinary text, and a list is one address in pieces. */
export function addressPieces(text: string): (string | string[])[] {
  return text
    .split(/(https?:\/\/[^\s,“”’]+)/) // every second part is an address
    .map((part, i) => (i % 2 === 1 ? part.split(/(?<=\.)(?=[^.])/) : part))
    .filter((part) => part !== "");
}
