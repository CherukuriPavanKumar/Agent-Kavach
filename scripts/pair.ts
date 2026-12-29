// npm run pair: for developers. Everybody else uses the setup command, which also pairs.
import { pair } from "../server/pair.ts";
import { noteWords, numberHelp, numberText, tooManyText } from "../setup/pair-words.ts";

console.log('Open Kavach\'s side panel in your browser, and press "Connect" there. If it is paired already, press "Pair again" first.');
const result = await pair({
  signal: AbortSignal.timeout(5 * 60_000),
  onNumber: (number) => console.log(`\n${numberText(number)}\n${numberHelp}`),
  onNote: (note) => console.log(noteWords[note]),
});
const words = {
  paired: "Paired.",
  busy: "Kavach's port is in use. Close any agent that is using Kavach, then try again.",
  stopped: "Nobody connected.",
  too_many: tooManyText,
};
console.log(words[result]);
if (result !== "paired") process.exitCode = 1;
