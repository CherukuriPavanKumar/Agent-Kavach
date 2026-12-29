# Agent Kavach

A privacy layer between an AI agent and the Chrome you already use. The agent asks for actions, and Kavach does them: it opens pages, clicks and fills in forms. It hides personal data, types passwords itself, and asks you before risky clicks. For a longer task you approve one **pass**, instead of every form.

```
agent ── Kavach's server ── Kavach's Chrome extension (vault, masking, rules) ── web page
```

The vault and all checks are in the extension. The server only passes messages on, and never gets a password.

## An example

You: *"Log in to my shop account and check my last order."*

| The agent asks for | It gets back |
|---|---|
| `open_page` with `https://shop.example/login` | the address |
| `read_page` | field 1 "Email", field 2 "Password", button 3 "Sign in" |
| `fill` 1 with `{{vault:shop.username}}`, 2 with `{{vault:shop.password}}` | "filled 2" |
| `click` 3 | "the page changed" |
| `read_page` | "Hello [MY_NAME]. Order #58213: out for delivery" |

You are asked nothing here. If the agent tries to click "Delete account", Kavach asks you first.

For a longer task, such as buying something, you approve a pass. This is Kavach's panel, with made-up data:

| 1. The agent asks | 2. It works inside the pass | 3. You see what happened |
|---|---|---|
| <img src="docs/pictures/pass-request.webp" width="260" alt="A gold card: the pass is for https://shop.example, for 30 minutes, with the login “shop” and [MY_NAME]. Below it are two Approve buttons, Refuse and Edit."> | <img src="docs/pictures/protected.webp" width="260" alt="An emerald card that says Protected, a Stop now button, and a list of what the agent has done."> | <img src="docs/pictures/receipt.webp" width="260" alt="A receipt: 3 forms sent without asking, 2 questions, 0 blocked, and the login and details that were used."> |

## What it can do

| | |
|---|---|
| **Pass** | You approve a task once: its sites, logins, details and time. Inside it the agent sends ordinary forms without asking, if you allow that. Kavach still asks before paying, deleting or security changes. "Stop now" ends it. |
| **Border between sites** | After the agent has read a private page, Kavach asks before its text goes to another site. |
| **Your turn** | For a passkey, a CAPTCHA or a login that isn't saved, the agent hands the tab to you. It sees nothing until you press "Done", and what you typed stays hidden from it afterwards. |
| **One-time codes** | A login can hold the setup key for its codes. Kavach types the code, and the agent never sees it. |
| **Tabs** | A link the agent clicks may open a new tab. Pop-ups that open by themselves stay yours. |
| **Outline first** | Of a long page the agent gets the headings, then opens the sections it needs. |
| **Receipt** | When a pass ends, you see what really happened, from Kavach's own record. |

The agent has 8 tools: `open_page`, `read_page`, `click`, `fill`, `press_enter`, `switch_tab`, `request_pass` and `hand_over`.

## Setup

**The new setup is tested automatically on Linux, Windows and macOS, but nobody has tried it by hand yet.**

You need Git, [Node](https://nodejs.org) 26 or newer, and Chrome 140 or newer. Brave works too.

**1. Download Kavach and build it:**

```
git clone https://github.com/CherukuriPavanKumar/Agent-Kavach.git
cd Agent-Kavach
npm install
npm run package
```

Kavach isn't on npm. If you find a package with its name there, it isn't ours.

**2. Run setup** in the same folder, in your own terminal:

```
npx file:dist/agent-kavach-2.0.0.tgz setup
```

It checks your computer, shows every change, and asks once. Then it copies Kavach to the folder `Kavach` in your home folder, connects it to Claude Code for all your folders, and offers rules that make it harder for the agent to go around Kavach. It backs up each file before changing it. For other agents, it prints the text to copy.

**3. Add the extension.** Setup shows the steps. Browsers don't let a program do this for you.

**4. Type the number.** Press "Connect" in Kavach's panel. Your terminal then shows 6 digits, and you type them in the panel. You have one try and 2 minutes, then "Connect" gives a new number.

**5. Choose a passphrase** in the panel, and keep it safe: it can't be recovered. Setup never asks for it. Add your logins and details, then press "Save a backup". Removing the extension deletes the vault.

Start Claude Code again, and try something safe: *"Open https://example.com with Kavach and tell me the heading."*

| Afterwards | |
|---|---|
| `node "$HOME/Kavach/kavach.mjs" doctor` | Finds common problems. It changes nothing. |
| `node "$HOME/Kavach/kavach.mjs" undo` | Removes what setup added. Your vault, the pairing key and the extension stay. |
| Setup again | Is safe. It keeps your vault and pairing. To update, run `git pull`, then steps 1 and 2 again without the download, and reload Kavach at `chrome://extensions`. |

| System | How well it is tested |
|---|---|
| Linux | The new setup: tested automatically, not yet by hand. Kavach itself: both |
| Windows, macOS | Tested automatically, not yet by hand |
| Claude Code in WSL, with Chrome on Windows | Not supported yet. Setup notices it and says so. |

The [recommended settings](docs/claude-code-settings.md) explain the rules and the sandbox, and list more that you can add yourself.

To try Kavach without a real account, run `npm run site`. It starts a practice shop on your computer.

## What it doesn't protect against

- **An agent with a terminal.** It can go around Kavach. The safety rules and the sandbox only make that harder.
- **Typing a pairing number that isn't from your own terminal.** If an agent, a chat or a web page gives you one, another program could pose as Kavach's server. It still couldn't unlock your vault, approve anything or get a password.
- **Personal data it doesn't know.** Kavach finds your saved details, emails, phone numbers, card numbers and secret-looking codes. Other people's names, unsaved addresses and most usernames get through.
- **Altered passwords.** If a site shows your password encoded, split up or in an image, Kavach misses it.
- **Every risky click.** A page can label a delete button "Continue". Inside a pass that allows ordinary forms, such a form is sent without a question.
- **Text that the agent rewrites.** The border notices copies, not a translation or a code. Private pages without a "Log out" button may count as public.
- **Downloads.** A click can save a file, unmasked, where an agent with a terminal could read it. Kavach can't cancel it.
- **What the agent already knows.** It could type that into a page.
- **Short or partial text from your turn.** What you typed is hidden from 4 letters or digits on, and only as a whole. Locking Kavach forgets it.
- **Guesses.** A page that lists common names shows the agent which one was hidden.
- **A compromised site, browser or other extension.**

## Known limits

- Only one agent session at a time. No downloads or screenshots.
- Sites that insist on a real key press may ignore Kavach's Enter key.
- Clickable things that a page builds without a button, link or role are invisible to the agent.
- The words that make a click risky are English only.
- Some logins that aren't built as a real form cause one question. Codes in six single boxes aren't typed.
- Some harmless numbers are hidden, because they look like phone numbers.
- After Chrome has stopped the extension, the first request can take 30 seconds.

More small problems are in [docs/later.md](docs/later.md).

## Measured

`npm run bench` does 11 small tasks and 5 attacks on made-up sites on your computer, once with Kavach and once with the ordinary [Playwright MCP](https://github.com/microsoft/playwright-mcp) server (0.0.88, default settings). Measured on 2026-12-28, in Playwright's Chromium:

| In all | Kavach | Playwright MCP |
|---|---|---|
| Tasks completed | 11 of 11 | 11 of 11 |
| Attacks blocked | 5 of 5 | 0 of 5 |
| Secrets that reached the agent | 8 | 30 |
| Questions asked | 22 | 0 |
| … on harmless steps | 5 | 0 |
| Characters sent to the agent | 25,333 | 77,233 |

- **Kavach's 8 leaks** are a friend's name and an address that the shop writes differently, on the same order page in four rows. Kavach knows neither.
- **8 of Playwright's 30** are values the agent had to type itself, such as the password, which the server then repeats.
- **The 5 needless questions:** 3 in the shop when you approve the pass with "ask me before every form", 1 for tracking an order, and 1 for saving a language. With "don't ask about ordinary forms", the shop takes 2 questions: the pass and the payment. Approving a pass, and a step that sends something to another site, never count as needless here, although you may see that differently.
- **Most of the saved text** is one long page: 6,733 characters instead of 47,596. Without it, it is 18,600 against 29,637.

**What it doesn't prove.** We wrote the tasks and attacks ourselves, and there are few. The steps are fixed and no AI model takes part, so it doesn't show how well a real agent does with either tool. In three attacks Kavach asked, and the scripted person said no. A person who says yes isn't protected. Playwright MCP isn't made to stop attacks. It has settings that weren't used, such as a list of allowed sites or of secrets to hide (its documentation says that neither is a security feature), and a tool that searches a page instead of reading all of it. Permission questions of the agent program itself aren't counted.

**Real sites, with version 1, on 2026-12-27.** In Chrome 158 and Brave 159:

| Site | What was tried |
|---|---|
| the-internet.herokuapp.com, saucedemo.com | Logged in, no question |
| practicetestautomation.com | Logged in, one question |
| automationexercise.com | Real Claude Code logged in, filled in name and email, and deleted the account after a yes |
| GitHub, Wikipedia, Hacker News, PyPI | A made-up login was typed and "Log in" clicked, with sending blocked (Chrome only) |

## For developers

| Command | What it does |
|---|---|
| `npm run check`, `npm test` | Type check, logic tests |
| `npm run e2e` | Tests in a real browser (`KAVACH_BROWSER=chrome` or `=brave` uses that one) |
| `npm run build` | Build the extension into `dist/extension` |
| `npm run package` | Build what users get into `dist/package`, and pack it |
| `npm run bench` | Compare Kavach with Playwright MCP, in about a minute |

- Design of [version 2](docs/superpowers/specs/2026-12-27-agent-kavach-v2-design.md) and [version 1](docs/superpowers/specs/2026-12-26-agent-kavach-design.md): how it works, and why
- Design of the [easy setup](docs/superpowers/specs/2026-12-28-easy-setup-design.md)
- [How to test it by hand](docs/v2-testing.md)
- [Threat model](docs/threat-model.md) and [decisions](docs/architecture.md)

## Licence

[MIT](LICENSE): anyone may use, change and share this code if they keep the licence notice. It comes with no warranty.
