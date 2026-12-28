// The second half of the setup command: the user adds the extension, and Kavach pairs with it.
import { checkConnection, type Connection } from "../server/check.ts";
import { pair } from "../server/pair.ts";
import type { Computer } from "./computer.ts";
import { pathIn } from "./plan.ts";
import type { Terminal } from "./terminal.ts";

/** "isNew" says that the extension's files have just changed. */
type Options = { signal: AbortSignal; isNew: boolean };

/** Waits for as long as the user needs. Gives how it ended. */
export async function connectBrowser(terminal: Terminal, computer: Computer, { signal, isNew }: Options): Promise<Connection> {
  terminal.say("\nLooking for Kavach in your browser. If it isn't there yet, this takes half a minute.");
  let connection = await checkConnection();
  if (connection === "connected" || connection === "busy") {
    if (isNew) terminal.say(newFilesText(computer));
    return connection;
  }

  terminal.say(extensionSteps(computer));
  while (!signal.aborted) {
    if (connection === "nobody") { // there is a key, and maybe the browser is only closed
      connection = await checkConnection();
      continue;
    }
    if (connection !== "no_key" && connection !== "wrong_key") break;
    const result = await pair({
      signal,
      onNumber: (number) =>
        terminal.say(`\n  Your number is  ${number}\n\nIf Kavach's panel shows the same number, press "Connect" there. If not, press "No".`),
      onNote: (note) =>
        terminal.say(
          note === "already_paired"
            ? 'Kavach in your browser is paired already, with another key. Press "Pair again" at the bottom of its panel. Your vault stays.'
            : 'Not connected. To try again, press "Pair" at the bottom of Kavach\'s panel.',
        ),
    });
    if (result === "busy") return "busy";
    if (result === "stopped") break;
    terminal.say("Paired. Checking the connection.");
    connection = await checkConnection();
    if (connection === "nobody") return connection;
  }
  return connection;
}

const pagesOf = ({ browsers }: Computer) =>
  browsers.map(({ name }) => (name === "Brave" ? "brave://extensions in Brave" : "chrome://extensions in Chrome")).join(", or ");

function newFilesText(computer: Computer): string {
  return `
Your browser is paired already, but still uses the Kavach it had before. To use the new one:

  1. Press "Save a backup" in Kavach's panel, to be safe
  2. Open ${pagesOf(computer)}
  3. Press "Load unpacked", and choose this folder:
       ${pathIn(computer.places, "extension")}

Don't press "Remove", because that deletes your vault. With these steps, your vault and the pairing stay.`;
}

function extensionSteps(computer: Computer): string {
  return `
Now add the extension. Browsers don't let a program do this for you.

  1. Open ${pagesOf(computer)}
  2. Turn on "Developer mode", at the top right
  3. Press "Load unpacked", and choose this folder:
       ${pathIn(computer.places, "extension")}
  4. Press the puzzle icon beside the address bar, then "Agent Kavach". Its panel opens

If Kavach is in your browser already, don't press "Remove", because that deletes your vault. Save a backup in its panel,
then do the same steps. It keeps its ID, so your vault stays.

Waiting for Kavach's panel. Press Ctrl+C to stop, and run setup again later.`;
}
