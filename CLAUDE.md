# Agent Kavach

Kavach is a privacy layer between an AI agent and the user's own Chrome. The agent asks for actions; Kavach does them, hides personal data, and types passwords itself.

Version 1 is finished. We are building version 2.

- Design (the authority): `docs/superpowers/specs/2026-12-27-agent-kavach-v2-design.md`. For anything it doesn't mention: `docs/superpowers/specs/2026-12-26-agent-kavach-design.md`
- Why, and the acceptance criteria: `docs/kavach-v2-brief.md`. Promises: `docs/threat-model.md`
- Plan and progress: `docs/superpowers/plans/2026-12-27-agent-kavach-v2.md`. Continue at the first unticked step, and read only that stage.

## How we work

- One stage per session, with a commit after each task. Then explain it in simple words, name the 2 or 3 files to read, show how to try it, say what is still weak, ask two short questions, and stop.
- The user must be able to understand and explain every part. Explain new terms in one line.
- Write the failing test first, and watch it fail.
- A fresh reviewer checks the work after Stages 3, 4 and 8. No other subagents unless asked.
- Check current Chrome and MCP docs before relying on how they behave.
- Commit locally on `v2`, ticking the plan's steps in the same commit. Never push or merge.
- A changed version 1 test is explained in its commit. Never weaken a password check, or a promise in the threat model. If a feature conflicts with one, stop and ask.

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
| `npm run build` | Build the extension into `dist/extension` |
| `npm run pair` | Pair the server with the extension |
| `npm run site` | Start the practice site, to try Kavach by hand |
