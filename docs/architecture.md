# Agent Kavach: architecture

This file records architecture decisions as they are made. See `threat-model.md` for what the design has to protect.

## Decision 1: how the parts connect, and where the vault opens

Status: decided on 2026-12-26.

### Choice: A, WebSocket with the vault in the extension

```
agent ─stdio─ server ─WebSocket─ [ extension: vault + masking ] ─ page
```

- The agent starts the Kavach server and talks to it over stdio (the program's input and output), using MCP.
- The server talks to the extension over a WebSocket on `127.0.0.1` only.
- The vault and the masking both live in the extension. The server only ever receives masked text, and never receives a password.

A real password is only ever held by the extension's background worker, the content script in the login page, and the login page itself. The extension's vault screen also handles it when the user adds or edits an entry.

### Rules

1. **Locking.** The vault locks after 30 minutes without agent activity, when Chrome restarts, and when the user presses "Lock now". Keepalive messages do not count as agent activity.
2. **What stays in memory.** Decrypted passwords are never kept. One password is decrypted at the moment of a fill. `storage.session` (Chrome's memory-only storage) holds the vault's unlock key, plus the items added by Decision 3. Vault storage stays closed to content scripts.
3. **Fill timing.** The password is sent only to the exact document that was checked. Site, frame and field are checked again right before filling. If anything changed, the fill is cancelled.
4. **Pairing.** The user presses "Connect" in Kavach's panel, then types the 6 digits that the terminal shows (changed by Decision 13). Both sides then store a shared key. On every connection each side proves it has the key without sending it.
5. **Backup.** Removing the extension deletes the vault, so version 1 includes an encrypted export and import.
6. **Keepalive.** A WebSocket message is sent every 20 seconds while an agent is connected, so Chrome doesn't stop the background worker mid-task.
7. **One session at a time.** If a second agent session starts, it gets a clear error.
8. **Interrupted actions.** Kavach never repeats an interrupted click or submit automatically, because it may already have happened.

### Why not B: WebSocket with the vault in the server

- Passwords would sit in a program the agent started, and would cross the WebSocket on every fill.
- A program that stole the pairing key could pose as the extension and receive real passwords. In A, the same stolen key only allows the same checked requests the agent could already make.
- What we give up: the vault as an ordinary file that works across browsers.

### Why not C: Native Messaging with the vault in the extension

- It protects passwords as well as A does, has no open port, and keeps the worker alive more steadily.
- It needs one more program to build and explain, and that program must be registered separately for each browser.
- The server and the helper program would still need a local connection and a key between them, so pairing doesn't go away.
- We can switch from A to C later by replacing the connection module.

### Accepted costs

- One agent session at a time in version 1.
- The first connection may be delayed if the background worker is asleep.
- A program that can read the pairing key file can pose as the server. The threat model already excludes stopping this.

### First milestone: test two assumptions before building anything else

1. The unlock key in `storage.session` survives Chrome stopping the background worker. Chrome's docs imply this but don't state it.
2. The extension's background worker can open a WebSocket to `127.0.0.1` despite Chrome's newer local network restrictions. The only source found for the extension exemption is a forum reply.

If either fails, this decision is reopened.

## Decision 2: how Kavach reads and controls the page

Status: decided on 2026-12-26.

### Choice: content scripts only, for version 1

A content script is extension code that runs inside a page. Kavach adds its script only to tabs it controls, so none of its code runs in the user's other tabs. Chrome grants the extension access to all websites, so this limit is enforced by Kavach's code, not by Chrome.

### Rules

1. **Isolated world.** Kavach's scripts run in Chrome's isolated world, where page scripts can't see their variables. They never run in the page's own world.
2. **Element references.** The agent picks elements by short IDs that Kavach assigns, such as "button 12". CSS selectors and scripts are not accepted. If the page changed and the ID is stale, Kavach refuses and asks the agent to read the page again.
3. **Hidden text.** The agent is sent only what a person could see on the page, including parts reached by scrolling. This removes some hidden instructions, not all.
4. **New windows.** Pop-ups and all other tabs are off limits in version 1 (changed by Decision 7).
5. **Iframes from other sites.** Kavach can read them, with masking, but never fills secrets there.
6. **Clicks that seem to do nothing.**
   - Kavach waits for the page to settle before deciding a click had no effect, and never retries automatically.
   - It then tells the agent. Asking the user to click it themselves, with the button highlighted, moved to Later (Decision 7).

### Why not `chrome.debugger`

- **Password safety.** Its typing commands don't name a field, so the page could move the cursor and catch the password elsewhere. A content script can check a field and fill that same field in one step.
- **Smoothness.** It shows a warning bar in every browser window, and pressing Cancel ends control.
- **Simplicity.** It is a second control system to learn and explain.

What we give up: it sends real mouse and key events, which work on more sites. It could be added later as an opt-in for stubborn sites.

### To test once page control exists

- How many real login pages ignore clicks and typing from a content script. The docs don't say.

## Decision 3: what the agent receives, and how masking works

Status: decided on 2026-12-26.

### Reading a page

- The agent receives structured data: a list of items, each with a type (text, button, link, field), Kavach's ID where it has one, and the page's text as a separate value. Page text can never pass as a Kavach button, field or label.
- Website content is marked as data, not instructions.
- Everything sent to the agent goes through masking: text, button and field labels, page titles, image descriptions, web addresses and error messages.
- While the vault is locked, Kavach does not read pages, because it can't check My details.

### What is masked

| Strength | What |
|---|---|
| Always | Text inside form fields; parameter values in web addresses |
| Exact match | Vault passwords Kavach has filled since unlock; My details |
| Best effort | Emails, phone numbers, full card numbers and long secret-looking codes, found by pattern |
| Not masked | Other people's names, unsaved addresses, order details |

**Web addresses** keep parameter names and hide the values, such as `?session=[HIDDEN]`. Anything after `#` is hidden too.

**Fields.** The agent is told whether a text field is filled or empty. Checkbox states and dropdown choices are shown, masked like other text. For ordinary text the agent typed itself, Kavach says whether the field still matches it. It never does this for vault secrets or masked values.

**My details** is a short list the user saves in the encrypted vault, such as name, email, phone and address.

- Matching ignores case, spacing and punctuation, and finds text split across page elements.
- The user can add variants themselves, such as first name only. Suggesting them moved to Later (Decision 7).

### Labels

- A My details label, such as `[MY_EMAIL]`, is always the same.
- Other labels, such as `[EMAIL_1]`, stay the same across pages until the vault locks or the agent disconnects.
- Numbers are never reused, so an old label is refused and can't point to a different value.

### Using a masked value without seeing it

The agent asks Kavach to type a label into a field, and Kavach types the real value.

- On the site where Kavach saw the value: no prompt.
- On another site: ask once, showing every value and the destination.
- In a frame from another site: refused.
- The agent can fill several fields in one request, so one form causes at most one prompt.

### Revealing a masked value

Moved to Later (Decision 4). In version 1 nothing can be revealed, and the agent has to tell the user what it is missing.

If masking misses something, the user can see it in the panel and add it to My details. That protects future reads only.

### Changes to the vault rules in Decision 1

1. On each page read, Kavach briefly decrypts the passwords it has filled since unlock, checks the outgoing text for them, and discards them.
2. `storage.session` also holds the label list, which includes real emails and phone numbers, and the record of what was sent to the agent. It never holds passwords. Both are cleared when the vault locks.

### Must be tested

- A malicious page whose text imitates Kavach's buttons, fields and labels.

## Decision 4: agent tools

Status: decided on 2026-12-26.

Four tools:

| Tool | What it does |
|---|---|
| `open_page` | Opens a web address in the Kavach tab. Only `http` and `https`. Refuses an address containing a label or vault reference, and never replaces one. |
| `read_page` | Returns the masked page, plus the names of vault entries for that site |
| `click` | Clicks one item by its Kavach ID |
| `fill` | Fills several fields at once with text, labels or vault references. Never submits. |

`reveal` moved to Later because the test login doesn't need it. `list_tabs` was removed because pop-ups are off limits.

## Decision 5: risky clicks

Status: decided on 2026-12-26.

Fixed rules, checked in order. We chose rules over an AI model because they are free, testable and explainable.

1. The login exception in `threat-model.md` applies: don't ask.
2. The label or form contains a risky word: ask every time. Whole words only. For a plain link, only when the label starts with the word, such as "Delete".
3. It submits a form: ask, unless it is a plain search.
4. It is a button with no readable label: ask.
5. Anything else: don't ask.

**Approvals**

- They appear in the side panel. Chrome only lets a side panel open after a user action, so if it is closed Kavach opens a small window of its own.
- They never appear inside a web page, because a page could fake them.
- One approval covers one click on one button. No answer within 90 seconds counts as no.
- If the agent's request ends or times out, the approval is cancelled.

**Why 90 seconds and not two minutes.** Claude Code's own limits for a local server are far longer (about 28 hours in total, 30 minutes without a response). But it moves a tool call to the background once it passes two minutes, so a two-minute approval plus the click would overrun. 90 seconds leaves room.

## Decision 6: tech stack

Status: decided on 2026-12-26.

| Choice | Reason |
|---|---|
| TypeScript, in `shared/`, `server/` and `extension/` | One definition of every message |
| Node 26 | Runs TypeScript directly, so the server needs no build step |
| `@modelcontextprotocol/server` | Official MCP library; supports old and new agents |
| `zod` | Checks messages on both sides; the MCP library already uses it |
| `ws` | Node has no built-in WebSocket server; adds no further packages |
| `esbuild` (development only) | Chrome can't run TypeScript |
| Plain HTML and CSS | The panel is too small to need a framework |
| Chrome's built-in encryption | No encryption package to trust |
| Node's test runner and Playwright | Fast logic tests, plus tests in a real browser |

- **Vault encryption:** AES-256-GCM, with the key made from the passphrase by PBKDF2-HMAC-SHA256 at 600,000 rounds, the count OWASP currently recommends. OWASP prefers Argon2id, but we couldn't confirm that Chrome includes it. The vault records its method so it can be upgraded.
- **Passphrase:** must be strong. Kavach suggests four or more random words.
- **Testing:** Chrome no longer allows automated extension loading, so Playwright uses its own Chromium. Real Chrome is checked by hand.

## Decision 7: version 1 scope

Status: decided on 2026-12-26.

**In:** the two early tests, pairing and connection, the four tools, masking and My details, the vault with locking and encrypted backup, the side panel, and recommended Claude Code settings.

**Later:** reveal, suggested variants for My details, the "click it yourself" panel with highlighting, pop-ups as Kavach tabs, two-page logins, rich text editors, downloads, screenshots, Firefox and `chrome.debugger`.

**Cut first if it takes too long:** prompts for using details on a new site (Kavach would refuse instead), then backup export and import.

**Never cut:** masking, fill checks, locking, pairing and the password leak test.

**Known limits:** search boxes that only work with the Enter key, logins that ask for the username on a separate page (one prompt), and English-only risky words.

---

The decisions for version 2. The [design](superpowers/specs/2026-12-27-agent-kavach-v2-design.md) has the details.

## Decision 8: the pass

Status: decided on 2026-12-27.

- You approve one task: its sites, logins, details and time. Version 1's rules still run first. A pass can only skip a question that they would ask.
- Forms and messages without asking are separate choices, off at first.
- The agent can ask for more, but only you can add it. After a pass has ended, the agent can't act until you allow it.
- **Rejected:** letting the agent say which steps are harmless. A tricked agent would lie.

## Decision 9: the border between sites

Status: decided on 2026-12-27.

- Kavach remembers what the agent has read on each site, in memory only. Before text of the agent goes to another site, it compares.
- After a private site it asks about any text. After a public one, only about copies.
- **Rejected:** asking an AI model whether text is private. It costs money, and a page could trick it.

## Decision 10: tabs and your turn

Status: decided on 2026-12-27.

- A tab that opens from the agent's own click is Kavach's. A pop-up window, and a tab that opens by itself, is yours until you press "Done".
- During your turn every tool is refused. A turn never ends by itself, because the agent could then get control while you type.
- **Changed on 2026-12-28:** Kavach notices what you type in your turn, to hide it afterwards as `[YOU_TYPED_1]`. Before, a page that repeated it gave it to the agent. It keeps a fingerprint made with a secret key (HMAC), not the text.
- **Rejected:** keeping the text encrypted. The key would be in the same memory, so the text could simply be opened again. A fingerprint can only be guessed. The price is that the agent can't have it typed again.

## Decision 11: one-time codes in the vault

Status: decided on 2026-12-27.

- The setup key is encrypted with the login. The code is made in the extension with Chrome's own cryptography, so no package was added.
- **The price:** password and code are then in one place, which is weaker than a second device. Adding a key is your choice for each login.

## Decision 12: the receipt and the bench

Status: decided on 2026-12-27.

- The receipt is made from Kavach's log. The agent's words are only quoted in it.
- The bench uses fixed steps and no AI model, so it is free and gives the same table each time. The website decides whether a task was done, and never the tool.
- `@playwright/mcp` is the only new package, and only the bench uses it.

## Decision 13: easy setup, and pairing by number

Status: decided on 2026-12-28. The [design](superpowers/specs/2026-12-28-easy-setup-design.md) has the details.

- The user types 6 digits instead of a 26-letter code. Both sides make the key together (Diffie-Hellman). The digits prove to each side that no program is in between, and that somebody read them in the terminal.
- The digits are typed, not compared, because a person can press "Connect" without comparing. The panel never gets the number, so it can't show it.
- The terminal shows a number only after "Connect". Each works once, for 2 minutes. Setup stops after 5, because a program could otherwise connect again and again until one fits.
- **The price:** a person can still type a number that somebody else gives them.
- **Rejected:** a key file inside the extension's folder. It needs no digits, but then nothing shows who made the key.
- Existing pairings stay valid.

## Decision 14: a setup in four steps

Status: decided on 2026-12-29. [Changed in 2.1.0](superpowers/specs/2026-12-28-easy-setup-design.md#changed-in-210) has the details.

- Users get one file from a GitHub release, and one command that downloads and starts it. The terminal and the panel count the same four steps.
- The extension opens a welcome page once, because Chrome hides a new extension behind the puzzle icon.
- A new user connects first and chooses a passphrase afterwards. So the panel always has one thing to do next.
- **The price:** the command is long, because it names the exact version. A short one needs the npm registry or the Chrome Web Store.
- **Rejected:** connecting without a press on "Connect". The threat model promises that press.
