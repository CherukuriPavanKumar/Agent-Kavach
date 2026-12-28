// npm run pair: for developers. Everybody else uses the setup command, which also pairs.
import { pair } from "../server/pair.ts";

console.log('Open Kavach\'s side panel in your browser. If it is paired already, press "Pair again" there.');
const result = await pair({
  signal: AbortSignal.timeout(5 * 60_000),
  onNumber: (number) => console.log(`Your number is ${number}. If the panel shows the same one, press "Connect" there.`),
  onNote: (note) =>
    console.log(note === "already_paired" ? 'Kavach is paired already. Press "Pair again" in its panel.' : "Not connected. Waiting for another try."),
});
const words = { paired: "Paired.", busy: "Kavach's port is in use. Close any agent that is using Kavach, then try again.", stopped: "Nobody connected." };
console.log(words[result]);
if (result !== "paired") process.exitCode = 1;
