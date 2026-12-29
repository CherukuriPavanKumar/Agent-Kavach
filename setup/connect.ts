// The second half of the setup command: the user adds the extension, and Kavach pairs with it.
import { setTimeout as sleep } from "node:timers/promises";
import { checkConnection, type Connection } from "../server/check.ts";
import { readKey } from "../server/key-file.ts";
import { pair, type PairNote } from "../server/pair.ts";
import { STEPS, stepNumber } from "../shared/start.ts";
import type { Browser } from "./browsers.ts";
import { usableBrowsers, type Computer } from "./computer.ts";
import { copyText, extensionsPage, isRunning, openExtensionsPage } from "./desktop.ts";
import { noteWords, numberHelp, numberText, tooManyText } from "./pair-words.ts";
import { pathIn } from "./plan.ts";
import type { System } from "./places.ts";
import type { Terminal } from "./terminal.ts";

/** What setup does outside its own window. Tests put in their own, so that they don't touch the user's browser. */
export type Desktop = {
  copy(text: string): Promise<boolean>;
  openPage(browser: Browser): ReturnType<typeof openExtensionsPage>;
  isRunning(browser: Browser): Promise<boolean>;
};

type Options = {
  signal: AbortSignal;
  isNew: boolean; // the extension's files have just changed
  desktop?: Desktop;
  helpMs?: number; // how long nothing may happen before setup says what could be wrong
  checkMs?: number;
  busyMs?: number;
};

const OPEN_PANEL = 'press the puzzle icon beside the address bar, then "Agent Kavach"';

/** Waits for as long as the user needs. Gives how it ended. */
export async function connectBrowser(terminal: Terminal, computer: Computer, options: Options): Promise<Connection> {
  const { places, env } = computer;
  const { signal, isNew, helpMs = 60_000, checkMs, busyMs = 2000 } = options;
  const desktop = options.desktop ?? {
    copy: (text) => copyText(text, places, env),
    openPage: (browser) => openExtensionsPage(browser, places, env),
    isRunning: (browser) => isRunning(browser, places.system),
  };

  const hasKey = (await readKey()) !== null;
  if (hasKey) terminal.say("\nLooking for Kavach in your browser. This can take half a minute.");
  let connection = await checkConnection({ waitMs: checkMs });
  if (connection === "connected" || connection === "busy") {
    if (isNew) terminal.say(newFilesText(computer));
    return connection;
  }

  let browser = usableBrowsers(computer)[0]!;
  const isClosed = async () => !(await desktop.isRunning(browser));
  const closedText = () => `\n${browser.name} is closed. Open it, then Kavach: ${OPEN_PANEL}.`;

  /** Shows how to add the extension. */
  async function add(): Promise<void> {
    terminal.heading(`${stepNumber("add")}: ${STEPS.add}`);
    const all = usableBrowsers(computer);
    if (all.length > 1) browser = all[await terminal.choose("Which browser do you want to use Kavach in?", all.map(({ name }) => name))]!;
    const folder = pathIn(places, "extension");
    const isCopied = await desktop.copy(folder);
    terminal.say(addSteps({ browser, folder, isCopied, opened: await desktop.openPage(browser), system: places.system }));
  }

  const waiting = "\nWaiting for you. Setup goes on by itself. If you stop, run it again: it continues here.";
  if (connection === "nobody") terminal.say((await isClosed()) ? closedText() : `\nKavach in your browser didn't answer. Open it: ${OPEN_PANEL}.`);
  else if (connection === "no_key") {
    await add();
    terminal.say(waiting);
  }

  // When nothing has happened for a while, the user is probably stuck.
  const arrived = new AbortController();
  const help = async () => {
    await sleep(helpMs, null, { signal: AbortSignal.any([signal, arrived.signal]) });
    if (await isClosed()) return terminal.say(closedText());
    if (hasKey) await add();
    else terminal.say(helpText(browser, pathIn(places, "extension")));
  };
  void help().catch(() => {}); // it was stopped

  const note = async (what: PairNote) => {
    if (what === "arrived") {
      arrived.abort();
      terminal.heading(`${stepNumber("connect")}: ${STEPS.connect}`);
    }
    const isAway = what === "went_away" || what === "number_ended";
    terminal.say(isAway && (await isClosed()) ? closedText() : noteWords[what]);
  };

  const showNumber = (number: string) => {
    terminal.heading(numberText(number));
    terminal.say(numberHelp);
  };

  let saidBusy = false;
  try {
    while (!signal.aborted) {
      if (connection === "nobody") { // there is a key, and maybe the browser is only closed
        connection = await checkConnection({ waitMs: checkMs ?? 5000 });
        continue;
      }
      if (connection !== "no_key" && connection !== "wrong_key") break;
      const result = await pair({ signal, onNumber: showNumber, onNote: (what) => void note(what) });
      if (result === "busy") {
        if (!saidBusy) terminal.say("\nAnother program is using Kavach's connection. Usually that is Claude Code.\nClose Claude Code, and setup goes on.");
        saidBusy = true;
        await sleep(busyMs, null, { signal }).catch(() => {});
        continue;
      }
      if (result === "too_many") terminal.say(`\n${tooManyText}`);
      if (result !== "paired") break;
      connection = await checkConnection();
      if (connection === "connected") terminal.say("\nConnected.");
      if (connection === "nobody") break;
    }
  } finally {
    arrived.abort();
  }
  return connection;
}

type Add = { browser: Browser; folder: string; isCopied: boolean; opened: "page" | "tab" | "nothing"; system: System };

function addSteps({ browser, folder, isCopied, opened, system }: Add): string {
  const page = extensionsPage(browser);
  const go = {
    page: `Go to ${browser.name}. It shows its extensions page. If it doesn't, type ${page} in the address bar`,
    tab: `Go to ${browser.name}, where an empty tab has opened. Type ${page} there, and press Enter`,
    nothing: `Open ${browser.name}. Type ${page} in its address bar, and press Enter`,
  };
  const paste = {
    linux: "press Ctrl+L, then Ctrl+V, then Enter, and then Open or Select",
    mac: "press Cmd+Shift+G, then Cmd+V, then Enter, and then Select",
    windows: 'press Ctrl+V beside "Folder:", then "Select Folder"',
  };
  return `\nBrowsers let only you add an extension, so this part is yours:

  1. ${go[opened]}
  2. Turn on "Developer mode", at the top right
  3. Press "Load unpacked", and choose this folder:

       ${folder}
${isCopied ? `\n     It is copied already. In the window that opens, ${paste[system]}\n` : ""}
  4. Kavach's page opens. Press "Open Kavach" there`;
}

function helpText(browser: Browser, folder: string): string {
  return `
Nothing has happened yet. What do you see in ${browser.name}?

  "Manifest file is missing"
     You chose another folder. Press "Load unpacked" again, and choose
     ${folder}

  Kavach is in the list, but its page didn't open
     Then ${OPEN_PANEL}.`;
}

function newFilesText(computer: Computer): string {
  const page = usableBrowsers(computer).map((browser) => `${extensionsPage(browser)} in ${browser.name}`).join(", or ");
  return `
Kavach has new files, but your browser still uses the old ones. To change to the new ones:

  1. Press "Save a backup" in Kavach's panel, under Settings
  2. Open ${page}
  3. Press "Load unpacked", and choose this folder:

       ${pathIn(computer.places, "extension")}

Your vault and the pairing stay. Don't press "Remove", because that deletes your vault.`;
}
