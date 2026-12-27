# Agent Kavach: threat model, version 1

Status: confirmed on 2026-12-26.

## What we protect

- Vault passwords
- Personal data on pages the agent reads
- Tabs Kavach didn't open

## Who we defend against

- **A tricked agent.** Any request may come from a page that fooled the agent (prompt injection), so Kavach checks each request itself.
- **Malicious pages.** Lookalike sites, hidden instructions, embedded frames from other sites.
- **Other local programs, partly.** They can't connect without pairing.

A hostile agent or hostile program on the user's machine is not something version 1 is required to stop.

## What we promise

1. Only the user unlocks the vault, never the agent. Unlocking and approvals happen only in the extension UI, never in the agent's chat or terminal.
2. A password is filled only if both the site and the field are right. A password can't go into a comment box on the real GitHub.
3. Kavach never reads back a field it filled. Exact-match removal of known secrets is the backup, not the main defence.
4. The agent can't see or touch tabs Kavach didn't open.
5. Kavach asks before paying, sending, deleting or changing account settings when it recognises them. It also asks before a click that looks like it submits or changes something when it can't tell whether that is safe. Ordinary links and menus never ask.
6. The agent gets no screenshots and can't run its own JavaScript in the page, since either could expose a filled password.

### Login exception to promise 5

Kavach skips the prompt for submitting a form only when all of these are true:

- it just filled that form from the vault
- the form has exactly one password field
- the form submits to a site that secret is tied to
- every other field in it was filled from the same login
- nothing on the button, in the form, or in the title and headings above it says that it does more than log in, such as "Delete your account"

Sign-up, change-password and any other form follow the normal rules.

## What we don't promise

- **Stopping an agent with shell access.** It could go around Kavach. We reduce the risk with a recommended Claude Code config that blocks Chrome's profile folder (where the vault is), Kavach's pairing key file and other browser tools, but can't remove it.
- **Finding all personal data.** Names and addresses will sometimes get through.
- **Catching altered secrets.** Exact-match removal misses encoded, split or partial values, and text in images or screenshots.
- **Recognising every risky click.** A tricked agent can still do harm on the right site.
- **Containing what the agent already knows.** A tricked agent could type it into a page.
- **Protection from a compromised real site, browser or other extension.**

## Out of version 1

- Downloads. A downloaded file lands on disk, where an agent with shell access can read it unmasked.

The working example is therefore: log in and read a masked page.
