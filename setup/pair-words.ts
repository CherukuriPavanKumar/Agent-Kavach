// What the terminal says while pairing.
import type { PairNote } from "../server/pair.ts";

export const numberText = (number: string) =>
  `\n  Your number is  ${number}\n\nType it in Kavach's panel. It works once, for 2 minutes. Don't give it to anybody.`;

export const noteWords: Record<PairNote, string> = {
  not_agreed: 'Kavach in your browser didn\'t agree to pair. Press "Pair" or "Pair again" at the bottom of its panel. Your vault stays.',
  number_ended: 'That number no longer works. For a new one, press "Connect" in the panel. If you don\'t see it, press "Pair" at the bottom.',
};

export const tooManyText = `Five numbers didn't work, so pairing has stopped. You can run this again.
If you typed them correctly, or didn't ask for them, another program may be interfering. Then restart the computer first.`;
