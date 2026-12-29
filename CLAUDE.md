# Agent Kavach

Kavach is a privacy layer between an AI agent and the user's own Chrome. The agent asks for actions; Kavach does them, hides personal data, and types passwords itself.

Version 2.1.0 is built. New work starts only when the user asks for it.

- Design (the authority): `docs/superpowers/specs/2026-12-27-agent-kavach-v2-design.md`. For anything it doesn't mention: `docs/superpowers/specs/2026-12-26-agent-kavach-design.md`
- Design of the setup: `docs/superpowers/specs/2026-12-28-easy-setup-design.md`. Its last part, "Changed in 2.1.0", counts where it differs.
- Promises: `docs/threat-model.md`. Decisions and their reasons: `docs/architecture.md`
- Building and making a release: `CONTRIBUTING.md`
- Small known problems: `docs/later.md`. Testing by hand: `docs/v2-testing.md`

## How we work

- One piece of work at a time, with a commit after each. Then explain it in simple words, name the 2 or 3 files to read, show how to try it, say what is still weak, ask two short questions, and stop.
- The user must be able to understand and explain every part. Explain new terms in one line.
- Write the failing test first, and watch it fail.
- Run the closest tests while working, and the full logic and browser suites once at the end. Commit only when all pass.
- No subagents unless asked.
- Check current Chrome and MCP docs before relying on how they behave.
- Commit locally, on a branch and not on `main`. Never push, merge or publish.
- Fix a bug at once only if it could mislead the agent, leak data or repeat an action. Put others in `docs/later.md`.
- Don't change Kavach or a bench task just to improve a score.
- A changed test is explained in its commit. Never weaken a password check, or a promise in the threat model. If a feature conflicts with one, stop and ask.

## Rules for the code

- Simple, readable code. One job per file. No mock implementations of product behaviour.
- No new packages beyond version 1's ten, and `@playwright/mcp` for KavachBench only.
- Node runs `.ts` files directly: `.ts` in imports, `import type`, no enums, namespaces or parameter properties.
- Passwords and unmasked page text never leave the extension. Decrypted passwords are never stored.
- The server listens only on `127.0.0.1`. Only MCP messages go to stdout. Logs hold tool names, times and result codes.
- Refusals use the fixed text in `shared/refusals.ts`, never page text.

## Commands

| Command | What it does |
|---|---|
| `npm run check` | Type check |
| `npm test` | Logic tests |
| `npm run e2e` | Tests in a real browser |
| `npm run test:setup` | Tests of setup, doctor and undo, in temporary folders |
| `npm run build` | Build the extension into `dist/extension` |
| `npm run package` | Build the one file that users get, `dist/agent-kavach-<version>.tgz`. Nothing is published. |
| `npm run pair` | Pair the server with the extension, without the rest of setup |
| `npm run bench` | Compare Kavach with the Playwright MCP server |
| `npm run try` | Run setup as a new user would, apart from your own Chrome, vault and Claude Code. Only on Linux. |
| `npm run site` | Start the practice site, to try Kavach by hand |
