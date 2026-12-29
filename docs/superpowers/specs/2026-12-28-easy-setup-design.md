# Easy setup: design

Status: agreed on 2026-12-28. Changed on the same day: the user types the number, instead of comparing it. Built. Version 2.1.0 made it shorter: see "Changed in 2.1.0" at the end, which counts where it differs.

**Goal:** a stranger can install Kavach with one command, by adding the extension and choosing a passphrase. No building, and only 6 digits to type.

## What the user does

1. Runs the setup command. It checks the computer, shows every change, and asks once.
2. In `chrome://extensions`: turns on Developer mode, presses "Load unpacked", and chooses the folder that setup shows.
3. Opens Kavach's panel, presses "Connect", types the number that the terminal shows, and chooses a passphrase.

Then `doctor` finds common problems, and `undo` removes what setup added.

## What isn't possible

- Adding the extension for the user. Chrome 137 removed the command line way, and on Windows and macOS other installers must use the Web Store.
- Automatic updates. The user runs setup again and presses reload in Chrome.
- Stopping an agent that has a terminal. It can still go around Kavach.

## Decisions

### Pairing: type a number

| Way | Why not |
|---|---|
| Type a 26-letter code (versions 1 and 2) | Long, and copying it puts it in the clipboard |
| Compare a number in both places | Somebody may press "Connect" without comparing |
| A key file in the extension's folder | Nothing shows who made the key |
| Chrome's native messaging | A new permission, a helper for each browser, and nothing shows who asks |

- Both sides make a one-time key pair and swap the public halves (Diffie-Hellman). From them, each works out the same secret key, which is never sent. The user types the terminal's 6 digits in the panel. The panel never gets the number.
- The number is the sum of two parts: one that both sides work out from the keys, and random digits that only the server knows. The first shows that no program is in between. The second shows that somebody read the terminal, so a program that only says it is the extension can't pair.
- Both halves are fixed before anybody can work out the number. The server first sends a fingerprint, which is a promise of its half. After "Connect" the extension sends its half, and only then the server shows the promised one. So a program in between can't search for a half that gives a matching number.
- Each side also promises the digits before it sees the other's. So nobody can copy the answer. A program that doesn't know the number has at most two chances in a million: that both sides' numbers happen to be the same, or one guess. `shared/pairing.ts` lists the steps.
- A number works once, for 2 minutes. The server shows one at a time and stops after 5, so connecting again and again doesn't help either.
- An unpaired extension looks for setup only while its panel is open. A paired one ignores it, unless the user pressed "Pair again".
- A pairing that exists stays valid. Only the way to make a new one changed.
- **Price:** somebody may type a number that an agent gives them. The agent's program could then pose as Kavach's server. It still couldn't unlock the vault, approve anything or get a password.

### Files

- `npm run package` builds one folder: `kavach.mjs` (setup, doctor, undo), `server.mjs` and `extension/`. Everything is bundled into plain JavaScript, because Node refuses TypeScript inside `node_modules`. So it has no dependencies, and runs on Node 22 and newer.
- Setup copies it to `~/Kavach`. The folder is visible, because Chrome's folder picker hides others. If a folder with that name exists and setup didn't make it, setup stops.
- `~/Kavach/setup.json` lists what setup added. Setup writes it before each change, so that an interrupted setup can be undone.

### Settings

- Setup only adds. It never changes a value that is there, and says so if one is in the way. Each file is backed up first, beside itself.
- Claude Code's own command adds and removes the server. An older entry is remembered, and `undo` puts it back.
- **Safety rules:** Claude's file tools can't read the browser profiles and the pairing key, or change `~/Kavach`.
- **Sandbox:** a separate choice, because it can interrupt other work. Where it can't run, setup hides it and says why.
- If a settings file isn't valid JSON, setup stops without touching it.

### Agents

- `setup` and `undo` need a real terminal, and refuse inside a command that Claude Code started. This only makes it harder. The protection is that pairing, unlocking and approving happen in the panel.
- `doctor` only reads, and never shows the key.
- Nothing here asks for the passphrase.

### Undo

It removes the Claude Code entry, the rules, the server and the program. It keeps:

- the vault, which is in the browser
- the pairing key
- `~/Kavach/extension`, because the browser loads the extension from there. The user removes that one last, after a backup, because removing the extension deletes the vault.

### Differences between systems

| | Linux | macOS | Windows |
|---|---|---|---|
| Browser profile | `~/.config/…`, or `$CHROME_CONFIG_HOME` / `$XDG_CONFIG_HOME` | `~/Library/Application Support/…` | `%LOCALAPPDATA%\…` |
| Browser version | `--version` | `--version` | The version folder beside `chrome.exe`, because `--version` opens a window |
| Pairing key | File mode 600, folder 700 | Same | `icacls` allows only the user's own account. The check compares account numbers (SIDs), and also accepts SYSTEM and Administrators, which can get at every file, like root. If anybody else could read it, no key is written. |
| Starting `claude` | Directly | Directly | `claude.exe` directly, and `claude.cmd` (from npm) through `cmd.exe` |
| Sandbox | Needs `bubblewrap` and `socat`, and a test run | Yes | No |

**WSL:** Claude Code inside WSL with Chrome on Windows isn't supported. Setup notices it, explains it and stops. With Chrome inside WSL it goes on.

### Publishing

Nothing is published. The package is marked private, so that `npm publish` refuses. Until the name `agent-kavach` is ours on npm, no text may tell anybody to run `npx agent-kavach`: somebody else could take the name.

## Pieces

1. Pairing by number, first compared and then typed
2. The package, and finding folders and programs on each system
3. Settings, Claude Code and the record: add, and remove exactly that
4. `setup`, `doctor` and `undo`, with a browser test from start to finish
5. The workflow for Linux, Windows and macOS, and the README

Each starts with its tests, in temporary folders. The full suites run once at the end.

## Changed in 2.1.0

**Goal:** somebody who has never seen Kavach runs one command, and always sees one thing to do next.

| Step | Where | What the user does |
|---|---|---|
| 1 of 4: Install | Terminal | Reads the changes, and agrees |
| 2 of 4: Add Kavach to your browser | Browser | Loads the folder, and presses "Open Kavach" on the page that opens |
| 3 of 4: Connect | Panel | Presses "Connect", and types the 6 digits |
| 4 of 4: Choose a passphrase | Panel | Chooses it |

- **One file.** `npx` downloads the package from a GitHub release and starts it. The address contains the version, because npx keeps what it downloaded from an address and wouldn't notice a new file there. `--allow-remote=root` is needed since npm 12, which otherwise refuses addresses.
- **One question.** Setup lists every change in short, and asks once. The exact paths and rules, the sandbox, and installing without the rules are behind "Show details and other choices".
- **The browser's part.** Setup copies the folder's path and starts the browser. Chrome ignores `chrome://extensions` from another program on Linux, so there the user types it into the empty tab. By Chromium's source it is the same on Windows, and works on macOS. Neither was tried.
- **Welcome page.** It opens only when Chrome reports a new install, and there is no vault or pairing. A press on its button may open the side panel, so no permission was added.
- **The steps follow each other.** Setup notices when the panel opens, and the panel notices when setup runs. A new user can choose a passphrase only after connecting. A backup can be restored before that, under "Settings and backup".
- **"Connect" stays a press of its own,** because the threat model promises it.
- **The end.** Until an agent has connected for the first time, the panel shows only one sentence to paste into Claude Code.
- **Problems** say what happened and one thing to do. Running setup again skips what is done.
