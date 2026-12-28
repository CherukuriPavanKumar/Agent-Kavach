# Agent Kavach: threat model

Status: version 1 confirmed on 2026-12-26, and version 2 agreed on 2026-12-27. All of it is built. Promise 9 changed on 2026-12-28, because you asked for it. Pairing by typing a number was agreed on the same day. This text describes version 2 with the easy setup.

## What we protect

- Vault passwords
- Personal data on pages the agent reads
- Tabs Kavach didn't open

## Who we defend against

- **A tricked agent.** Any request may come from a page that fooled the agent (prompt injection), so Kavach checks each request itself.
- **Malicious pages.** Lookalike sites, hidden instructions, embedded frames from other sites.
- **Other local programs, partly.** They can't connect without pairing, and only the user can pair, by pressing "Connect" in Kavach's panel and typing the number that their terminal shows.

A hostile agent or hostile program on the user's machine is not something Kavach is required to stop.

## What we promise

1. Only the user unlocks the vault, never the agent. Unlocking and approvals happen only in the extension UI, never in the agent's chat or terminal.
2. A password is filled only if both the site and the field are right. A password can't go into a comment box on the real GitHub.
3. Kavach never reads back a field it filled. Exact-match removal of known secrets is the backup, not the main defence.
4. The agent can't see or touch tabs that Kavach didn't open, or that a page in a Kavach tab didn't open. A small separate window, such as a sign-in pop-up, and any tab that opened without the agent's own click, stay yours until you press "Done". A sign-in page that opens as an ordinary tab after the agent's own click doesn't.
5. Kavach asks before paying, sending, deleting or changing account settings when it recognises them. It also asks before a click that looks like it submits or changes something when it can't tell whether that is safe. Ordinary links and menus never ask. Inside a pass this is weaker: see below.
6. The agent gets no screenshots and can't run its own JavaScript in the page, since either could expose a filled password.
7. The agent can't widen its own pass, or act after a pass has ended, until the user allows it. After "Stop now" that holds for every agent session, also a new one. When a pass ends in another way, such as by its time limit, it holds for the session that had it.
8. After the agent has read a private site, Kavach asks before text the agent wrote goes to another site, by typing or in an address, unless the user's pass allows that direction. For other sites it asks when the text is a copy. Clicking what is already on a page isn't checked, except a link that has text in it which the agent typed or opened before. Opening the front page of a site in the pass isn't checked either: the user has seen that name and approved it. This lasts until the agent session ends, also after the pass has ended.
9. While it is the user's turn, the agent can't read or control anything, and Kavach hides afterwards what the user typed. For that it notices the typing, but only during the turn. It keeps a fingerprint instead of the text, in memory only, and never sends either out of the extension. Only the user, a lock or a new agent session ends it. After a refusal, the agent can't ask again in that session until the user allows it.
10. A one-time code is typed only into a code field on its login's own site. The code and its setup key are never shown to the agent, or written to a log or a server message.
11. The receipt of a pass is made only from Kavach's own record. The agent's goal stands in it only as a quote. It has names of logins and labels of details, and never a password, a code, a setup key or a detail.

### Promise 5 inside a pass

This is the price of fewer questions, and the user accepted it on 2026-12-27.

- Version 1 asks before every form it can't judge. Inside a pass, Kavach doesn't ask if the user allowed ordinary forms for that pass: with a button when approving it, or later at a question about an ordinary form. The agent can ask for it once, in its request, but only the user's own press allows it.
- The choice is separate, never made for the user, and covers only the sites approved with that pass. It is never offered at a question about paying, deleting, a security change, a message, or a form in a frame.
- Kavach still asks if it sees signs of paying, deleting or a security change on the button, in the title, headings, nearby text or fields, or in the form's address. It also asks if the button has no readable label.
- **What can go wrong:** a harmful form without any such sign is sent without a question. Account settings that aren't about security, such as a display name, are changed without a question. A page's own script can also send something other than what its button and form show.
- A form in a frame always asks.
- The receipt lists every form sent this way.

### Login exception to promise 5

Kavach skips the prompt for submitting a form only when all of these are true:

- it just filled that form from the vault
- the form has exactly one password field
- the form submits to a site that secret is tied to
- every other field in it was filled from the same login
- nothing on the button, in the form, or in the title and headings above it says that it does more than log in, such as "Delete your account"

There is one more case, the first page of a two-page login. Kavach filled the username on that login's own site, it is the only field to fill in, the form has no password field and goes to an allowed site, the button only says something like "Next", and nothing around it is a danger sign.

Sign-up, change-password and any other form follow the normal rules.

## What we don't promise

- **Noticing where a pairing number comes from.** If a program or an agent starts a pairing, gives you its number, and you type it in Kavach's panel, it can pose as Kavach's server. It then gets what an agent gets: masked pages, and actions that Kavach checks and asks about. It can't unlock the vault, approve anything or get a password. Pressing "Pair again", or running setup again, replaces it.
- **Stopping an agent with shell access.** It could go around Kavach. We reduce the risk with a recommended Claude Code config that blocks Chrome's profile folder (where the vault is), Kavach's pairing key file and other browser tools, but can't remove it.
- **Finding all personal data.** Names and addresses will sometimes get through.
- **Catching altered secrets.** Exact-match removal misses encoded, split or partial values, and text in images or screenshots.
- **Recognising every risky click.** A tricked agent can still do harm on the right site.
- **Containing what the agent already knows.** A tricked agent could type it into a page.
- **Protection from a compromised real site, browser or other extension.**
- **Finding rewritten text.** Text from a public page that the agent rewrites, translates, encodes or splits up isn't noticed. Neither is a single ordinary word in a longer text or in the path of an address.
- **Recognising every private site.** The signs are a login by Kavach, a finished handoff, a saved detail or hidden password on a page, and a "Log out" or "Sign out" button or link, also in a closed menu. A private page without them counts as public, for example one in another language, or one that adds "Log out" only when its menu is opened.
- **Keeping a pass's agent from visiting any other site.** If a page sends it on, the other site has already loaded when Kavach asks. The agent learns nothing about it until you say yes. And a frame from another site is read as part of the page it is in.
- **Closing every way out.** Which link is clicked or which option is chosen can carry information. So can the names of the sites the agent asks for, a page's own scripts, and a site that sends visitors on to another one. Unusual spaces or a choice of words can hide a message in a text that the user allows.
- **Remembering across agent sessions.** If a conversation is continued in a new session, Kavach doesn't know what it read before, or that its pass ran out of time. An agent with shell access could start a new session itself. Only "Stop now" stops new sessions too.
- **Hiding everything the user types in a handoff.** Kavach hides a text of 4 or more letters or digits, as whole words, whatever its case, spacing and punctuation. It misses:
  - shorter text, such as "yes", a 3-digit card code or a short name
  - a part of what was typed, such as only the first name of a full name, or the last 4 digits of a longer number
  - text that a page rewrites, encodes, or shows in an image, and words inside a language without spaces
  - what the user chooses, ticks, says or uploads instead of typing it, and what the browser fills in without the user typing in that field
  - anything typed in the first moment of a page or window, before Kavach's script is there
  - everything, after a lock or in a new agent session, because then the fingerprints are gone. If a site still shows the text, the agent can read it.
- **Fingerprints against someone who can read Kavach's memory.** The key is in the same memory, so short text, such as a PIN, could be found by trying all of them. It protects against a readable copy lying around, not against a hostile program on the computer.
- **Keeping it from a page that guesses.** A page that shows a list of likely words lets the agent see which one is hidden, as with saved details.
- **Keeping downloads away from the agent.** A click, or an address the agent opens, can make Chrome save a file. It lands on your disk unmasked, where an agent with a terminal could read it. Kavach can't cancel it without the `downloads` permission. It can only tell the agent that no page opened, and that a file may have been saved. For a link that is marked as a download, or a download that a page's script starts, it may not even notice.
- **Two separate factors.** One-time codes in the same vault as the passwords are weaker than codes on another device.
- **A complete receipt.** It says what Kavach did, not what the agent did elsewhere or does with what it read. Nor what a website did by itself. A pass that a lock ends has no receipt, because the lock clears it.
