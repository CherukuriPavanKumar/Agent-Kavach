# Agent Kavach

Kavach is a privacy layer between an AI agent and the user's own Chrome. The agent asks for actions; Kavach does them, hides personal data, and types passwords itself.

- Design (the authority): `docs/superpowers/specs/2026-12-26-agent-kavach-design.md`
- Plan and progress: `docs/superpowers/plans/2026-12-26-agent-kavach-v1.md`. Continue at the first unticked step, and read only that task.

## How we work

- One plan task per session. Explain it in simple words, show how to try it, then stop.
- The user must be able to understand and explain every part. Explain new terms in one line.
- Write the failing test first, and watch it fail.
- A fresh reviewer checks the work after Tasks 4, 9 and 12. No other subagents unless asked.
- Check current Chrome and MCP docs before relying on how they behave.
- Commit locally on `agent-kavach-v1`, ticking the plan's steps in the same commit. Never push.

## Rules for the code

- Simple, readable code. One job per file. No mock implementations of product behaviour.
- No new packages beyond the ten in the plan.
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
| `npm run build` | Build the extension into `dist/extension` (from Task 3) |
| `npm run pair` | Pair the server with the extension (from Task 3) |
| `npm run site` | Start the practice site, to try Kavach by hand |
