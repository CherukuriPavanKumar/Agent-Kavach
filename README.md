# Agent Kavach

A privacy layer between an AI agent and the Chrome you already use. The agent asks for actions, and Kavach does them: it opens pages, clicks and fills in forms. It hides personal data, types passwords itself, and asks you before risky clicks.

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

## Setup

You need Node 26 and Chrome 140 or newer. Brave works too.

1. `npm install`, then `npm run build`.
2. In `chrome://extensions`, turn on Developer mode, press "Load unpacked" and choose `dist/extension`.
3. Click Kavach's icon to open its side panel. Create the vault, and keep the passphrase safe: it can't be recovered.
4. Press "Pair" in the panel, run `npm run pair` in your own terminal, and type the code there.
5. Add Kavach to Claude Code, with the full path of this folder:
   `claude mcp add --scope user kavach -- node /path/to/AgentKavach/server/main.ts`
6. Add the [recommended settings](docs/claude-code-settings.md), so that the agent can't easily go around Kavach. Start Claude Code in another folder than this one, so that it can't change Kavach itself.
7. Add your logins and details, then press "Save a backup". Removing the extension deletes the vault.

To try it without a real account, run `npm run site`. It starts a practice shop on your computer.

## What it doesn't protect against

- **An agent with shell access.** It could go around Kavach. The recommended settings only make that harder.
- **Personal data it doesn't know.** Kavach finds your saved details, emails, phone numbers, card numbers and secret-looking codes. Other people's names, unsaved addresses and most usernames get through.
- **Altered passwords.** If a site shows your password encoded, split up or in an image, Kavach misses it.
- **Every risky click.** A page can label a delete button "Continue".
- **What the agent already knows.** It could type that into a page.
- **Guesses.** A page that lists common names shows the agent which one was hidden.
- **A compromised site, browser or other extension.**

## Known limits

- Only one agent session at a time, in one tab. No pop-ups, downloads or screenshots.
- Search boxes that only work with the Enter key don't work.
- Clickable things that a page builds without a button, link or role are invisible to the agent.
- The words that make a click risky are English only.
- Logins that ask for the username on a separate page cause one question. So do some that aren't built as a real form.
- Some harmless numbers are hidden, because they look like phone numbers.
- After Chrome has stopped the extension, the first request can take 30 seconds.

**Real sites, on 2026-12-27.** In Chrome 158 and Brave 159:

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

- [Design](docs/superpowers/specs/2026-12-26-agent-kavach-design.md): how it works, and why
- [Threat model](docs/threat-model.md) and [decisions](docs/architecture.md)

## Licence

[MIT](LICENSE): anyone may use, change and share this code if they keep the licence notice. It comes with no warranty.
