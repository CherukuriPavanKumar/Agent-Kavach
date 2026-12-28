# Easy setup: design

Status: agreed on 2026-12-28. Built on the branch `setup`.

**Goal:** a stranger can install Kavach with one command, by adding the extension and choosing a passphrase. No building, and no code to type.

## What the user does

1. Runs the setup command. It checks the computer, shows every change, and asks once.
2. In `chrome://extensions`: turns on Developer mode, presses "Load unpacked", and chooses the folder that setup shows.
3. Opens Kavach's panel, compares a number with the one in the terminal, presses "Connect", and chooses a passphrase.

Then `doctor` finds common problems, and `undo` removes what setup added.

## What isn't possible

- Adding the extension for the user. Chrome 137 removed the command line way, and on Windows and macOS other installers must use the Web Store.
- Automatic updates. The user runs setup again and presses reload in Chrome.
- Stopping an agent that has a terminal. It can still go around Kavach.

## Decisions

### Pairing: compare a number

| Way | Why not |
|---|---|
| Type a code (versions 1 and 2) | Most steps |
| A key file in the extension's folder | The user has nothing to compare, so can't tell who made the key |
| Chrome's native messaging | A new permission, a helper for each browser, and nothing to compare |

- Both sides make a one-time key pair and swap the public halves (Diffie-Hellman). From them, each works out the same secret key and the same 6 digits. Neither is ever sent.
- The server first sends only a fingerprint of its half. So a program in between can't search for a half that gives matching digits: it has one try in a million.
- An unpaired extension looks for setup only while its panel is open. A paired one ignores it, unless the user pressed "Pair again".
- A pairing that exists stays valid. Only the way to make a new one changed.
- **Price:** somebody may press "Connect" without comparing. An agent that ran the pairing could then pose as Kavach's server. It still couldn't unlock the vault, approve anything or get a password.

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
| Pairing key | File mode 600, folder 700 | Same | `icacls`: only the user's own account. Node can't set this. |
| Starting `claude` | Directly | Directly | `claude.exe` directly, and `claude.cmd` (from npm) through `cmd.exe` |
| Sandbox | Needs `bubblewrap` and `socat`, and a test run | Yes | No |

**WSL:** Claude Code inside WSL with Chrome on Windows isn't supported. Setup notices it, explains it and stops. With Chrome inside WSL it goes on.

### Publishing

Nothing is published. The package is marked private, so that `npm publish` refuses. Until the name `agent-kavach` is ours on npm, no text may tell anybody to run `npx agent-kavach`: somebody else could take the name.

## Pieces

1. Pairing by number
2. The package, and finding folders and programs on each system
3. Settings, Claude Code and the record: add, and remove exactly that
4. `setup`, `doctor` and `undo`, with a browser test from start to finish
5. The workflow for Linux, Windows and macOS, and the README

Each starts with its tests, in temporary folders. The full suites run once at the end.
