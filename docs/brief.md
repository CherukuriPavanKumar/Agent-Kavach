# Agent Kavach: project brief

This is the starting context for a new project. Nothing is built yet. Read all of it, then follow "How I want to work" at the end. Do not write code yet.

## 1. The problem

People now give AI agents (Claude Code, Codex and others) a browser tool so the agent can do tasks for them. Whatever the page shows, the agent can read: names, emails, addresses, phone numbers, card details, session data, and passwords sitting in form fields. That content goes to a model provider and may end up in logs or transcripts. The user cannot easily tell what was read or where it went.

The usual protection is a permission prompt for every action. People get tired of these and either approve everything or turn the protection off.

## 2. The idea

Kavach is a privacy layer between an AI agent and the user's browser. It is not an agent.

The agent uses Kavach as its browser tool. Kavach operates the browser, decides what the agent is shown, and decides which actions go through. The agent finishes the task without receiving the user's personal data or passwords.

Two goals carry equal weight:

1. **Privacy.** Personal data and secrets do not reach the agent.
2. **Smoothness.** The user is not interrupted unless it matters. A safe tool that nags has failed.

## 3. Example

The user tells their agent: "Log in to GitHub and download my latest invoice."

1. The agent asks Kavach to open GitHub. Kavach opens a tab.
2. The agent asks for the page. It gets the page structure with personal data replaced by labels such as `[EMAIL_1]`.
3. The agent asks Kavach to fill the password using a reference such as `{{vault:github.password}}`. It never sees the value.
4. Kavach checks that the page and the frame really belong to GitHub, then types the password itself.
5. The agent finds the invoice and downloads it.
6. The user was not prompted, and can open a panel showing what the agent saw and which secret was used where.

## 4. Decided

- Users must not have to install a separate browser. Kavach works in the browser they already use.
- It should work with different agents, not only Claude Code.
- This is a rebuild. The old code was too tangled to understand, so do not reuse it or ask for it.
- I must be able to understand and explain every part. Prefer simple, readable code over clever code.

## 5. Proposed, open to challenge

These came out of earlier discussion. Question them and suggest better options where you see them.

- **Shape:** agent -> local Kavach server (MCP) -> browser extension -> page.
- **Language:** TypeScript throughout, with message types shared by the server and the extension.
- **Server to extension link:** either a localhost WebSocket with pairing (simpler, but opens a local port) or Chrome Native Messaging (no open port, harder setup). Current leaning: WebSocket first, behind one small module so it can be swapped later.
- **Tabs:** the agent works only in tabs Kavach opened, and cannot see the user's other tabs.
- **Vault:** encrypted on disk, unlocked once per session, each secret tied to the sites it may be used on.
- **Privacy drawer:** a side panel showing what the agent was sent, which secrets were used, and what was blocked.

Proposed interruption rules:

| Behaviour | Actions |
|---|---|
| Never ask | Reading masked pages, navigating, clicking, typing ordinary text, filling a secret on a site it is already tied to |
| Ask once, then remember | Using a secret on a new site, revealing a specific masked value |
| Always ask | Paying, sending messages or posts, deleting, changing account settings |
| Always block | Filling secrets into cross-origin iframes or lookalike domains, touching tabs Kavach did not open |

## 6. Hard problems to work through

The design must answer these honestly, including what Kavach cannot protect against.

1. **Going around Kavach.** A coding agent with shell access could read the vault file, start its own browser, or connect to the local server directly. What can Kavach enforce, and what depends on how the agent is configured?
2. **Local impersonation.** Another program on the machine can fake an extension's origin header. What does pairing need to do about that?
3. **Reading a secret back.** After a password is filled, the agent might read the field, click "show password", take a screenshot, or run JavaScript in the page.
4. **Imperfect masking.** Pattern matching finds emails and card numbers but misses names and addresses. It will also mask things the agent needs. What happens in each case?
5. **Screenshots.** Masking text does nothing for pixels. Should the first version have screenshots at all?
6. **Prompt injection.** A malicious page can tell the agent to leak data or misuse a secret.
7. **Recognising risky actions.** How does Kavach know that a click will pay, send or delete, without trusting what the agent says about it?

## 7. Constraints

- Development machine: Fedora Linux laptop, integrated graphics only. No dependence on a local GPU or a large local model.
- Free or very cheap to run. No server to maintain.
- Few dependencies, each with a stated reason.
- No mock implementations where real behaviour is needed.
- Claude Pro plan with a weekly limit. Keep sessions focused and avoid launching many subagents.

## 8. Suggested first version

One complete path, end to end: connect an agent, open a tab, read a masked page, click and type, fill one vault secret on its own site, and refuse the same fill on a different site.

It is done when:

- A real agent completes a login on a local test site.
- An automated test confirms the password appears nowhere in anything sent to the agent or written to logs.
- The same fill is refused on a different site and inside a cross-origin iframe.
- The login causes no prompts beyond unlocking the vault.

Leave for later: Firefox, cloud sync, team features, automatic detection of every kind of personal data.

## 9. How I want to work

1. Use the Superpowers brainstorming skill. Start by telling me in your own words what you think this project is, so I can correct you.
2. Discuss one topic at a time, in this order: threat model, architecture, tech stack, first version scope. For each, give me two or three options with trade-offs and your recommendation.
3. Check current documentation for Chrome extensions and MCP before relying on how they behave.
4. Explain new concepts simply as they come up. I want to learn this, not only receive it.
5. When we agree, write the design doc and wait for my approval. Then write a plan made of small milestones, each one runnable and testable.
6. After the plan is approved, create a short `CLAUDE.md` with the project rules and commands.
7. After each milestone, explain what was built and how it works before starting the next.
