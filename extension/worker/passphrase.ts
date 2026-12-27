// Suggests a passphrase, and checks that one is long enough to protect the vault.

/** Five words picked at random. With a list of 7,776 words that is about 64 bits: far too many to guess. */
export function suggestPassphrase(words: string[]): string {
  return Array.from({ length: 5 }, () => words[randomBelow(words.length)]).join("-");
}

/** At least 16 characters, and at least 5 different ones. */
export function isStrongEnough(passphrase: string): boolean {
  const characters = [...passphrase];
  return characters.length >= 16 && new Set(characters).size >= 5;
}

/** A random whole number from 0 up to, but not including, the limit. Every number is equally likely. */
function randomBelow(limit: number): number {
  const range = 2 ** 32; // how many different numbers a Uint32 can hold
  const fair = range - (range % limit); // numbers from here up would favour the first few results
  while (true) {
    const number = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (number < fair) return number % limit;
  }
}
