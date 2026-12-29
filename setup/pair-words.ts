// What the terminal says while pairing.
import type { PairNote } from "../server/pair.ts";

export const numberText = (number: string) => `  Your number is  ${number}`;
export const numberHelp = "\nType it in Kavach's panel. It works once, for 2 minutes. Don't give it to anybody.";

export const connectText = 'In Kavach\'s panel, press "Connect". This window then shows a number.';

const again = 'Press "Connect" in the panel for a new one.';

/** Each says what happened, and the one thing to do. */
export const noteWords: Record<PairNote, string> = {
  arrived: connectText,
  not_agreed: 'Kavach in your browser is paired already, so it didn\'t agree to pair.\nIn its panel, open Settings and press "Pair again". Your vault stays.',
  went_away: 'Nothing was connected, because you pressed "No" or Kavach was closed.\nOpen Kavach\'s panel to try again.',
  wrong_number: `\nThat wasn't the right number, so it no longer works.\n${again}`,
  too_late: `\nThe 2 minutes are over, so that number no longer works.\n${again}`,
  number_ended: `\nKavach was closed before you typed the number, so it no longer works.\nOpen its panel again, and press "Connect" for a new one.`,
};

export const tooManyText = `Five numbers didn't work, so pairing has stopped. Run setup again to go on.
If you typed them correctly, or didn't ask for them, another program may be interfering. Then restart the computer first.`;
