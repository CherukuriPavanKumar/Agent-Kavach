# Agent Kavach version 2: build brief

You may be starting with no memory of earlier sessions. This file, the repo and its docs are your full context. Read them before doing anything.

## 1. Project context

Kavach is a privacy layer between an AI agent and the user's own Chrome or Brave browser. It is not an agent. The agent asks, Kavach acts, and passwords and saved personal details never reach the agent.

Version 1 is built. Other products now hide passwords or mask pages, so version 2 needs a clearer purpose:

> **Give any AI agent a permission slip, not your whole browser.**

The user approves a task once. Kavach enforces its limits for the whole task, before, during and after login, and proves afterwards what happened. It works with any agent that supports MCP.

## 2. Existing architecture

This is my understanding. Check it against the code and `docs/`, and tell me where it is wrong.

- agent -> local MCP server (stdio) -> WebSocket on 127.0.0.1 -> Chrome extension -> page
- TypeScript in `shared/`, `server/` and `extension/`
- The vault, masking and all decisions live in the extension. The server only sees masked text.
- Pages are controlled with content scripts, not `chrome.debugger`.
- Tools: `open_page`, `read_page`, `click`, `fill`
- Approvals appear in the side panel, or in a small Kavach window if the panel is closed. Never inside a web page.

## 3. The problem

1. **Too many separate questions.** Approving clicks one by one makes people stop reading and press "yes".
2. **No limit on the task as a whole.** An agent reading a private page on one site can carry that information to another.
3. **Too much is shown.** The agent gets the whole page when it needs one part.
4. **No clear account afterwards.** The user cannot quickly see what was shared, used or blocked.
5. **Common sites do not work.** Enter-only search boxes, two-page logins, pop-ups and one-time codes fail.

## 4. What to build

### A. Task Pass (the heart of version 2)

- The agent requests a pass: goal, sites, which of my details and logins it needs, kinds of action, and a time limit.
- Kavach shows the request in its own words. The user can edit it, then approve or refuse. Any text written by the agent is clearly marked as the agent's claim.
- Inside the pass, allowed actions run without asking. Outside it, Kavach asks, showing only what would change.
- The agent can never widen its own pass. Every widening needs the user's approval.
- **Always ask, even inside a pass:** paying, deleting, and changing a password, email or security setting. Sending messages also asks, unless the user turned it on for that pass.
- A pass ends on the time limit, "Stop now", vault lock or browser restart.
- With no pass, version 1 rules apply unchanged.

### B. Data border control

- Kavach remembers which site each masked value and each piece of page text came from.
- Information from one site may go to another only if the pass allows that flow. Otherwise Kavach asks, showing the text, where it came from and where it is going.
- Check typed text and the whole address in `open_page`, because data can leak through a web address.
- Known values can be tracked exactly. Text the agent rewrites cannot. For signed-in or private pages, choose the cautious rule. State clearly in the docs what this misses.

### C. Outline first

- For large pages, `read_page` returns a short masked outline: headings, sections, forms and counts, each with a Kavach ID. The agent then opens the sections it needs.
- Small pages still come back in full, so simple tasks need no extra calls.
- Masking applies to outlines exactly as it does to pages.

### D. Privacy receipt

- When a pass ends, show a short plain summary: sites visited, details and logins used and where, what was masked, what was approved and what was blocked.
- Build it only from Kavach's own record, never from what the agent says.
- Say what Kavach cannot know, such as anything the agent did outside Kavach.
- It stays in memory and clears on lock. The user may export a masked copy.

### E. Make ordinary sites work

- **Enter key** for search boxes. Anywhere else, Enter counts as submitting and follows the risky-click rules.
- **Two-page logins**, without an extra prompt when Kavach filled the username itself on that login's own site.
- **Several tabs and pop-ups.** A tab opened from a Kavach tab becomes a Kavach tab. A blank tab the user opens does not. Other tabs stay invisible.
- **One-time codes** stored in the vault and typed only into a code field on that login's site. Never shown to the agent. Tell the user that keeping codes beside passwords is convenient but weaker.
- **"Your turn" handoff** for passkeys, CAPTCHAs and anything the user prefers to do. While the user acts, the agent cannot read or control the page. Nothing the user types is sent.

### F. KavachBench (small)

- About 10 local test tasks and 5 attacks: hidden instructions, a lookalike site, a cross-site leak, a leak through a web address, and an attempt to widen a pass.
- Compare Kavach with an ordinary browser tool on leaks, blocked attacks, tasks completed, prompts shown and text sent.
- The default run uses scripted steps, not a paid model, so it is free and repeatable. Real agent runs are optional and few.
- Report failures too. Do not claim more than was measured.

## 5. Constraints

- Every promise in `docs/threat-model.md` still holds. Never weaken one to make a feature or test pass. If a feature conflicts with a promise, stop and tell me.
- Do not rewrite working code. Read it first and change it in small steps.
- An existing vault and its backups must still open. Test this before changing how anything is stored.
- Secrets and real personal details never appear in agent output, server messages, logs or error text.
- Few dependencies, each with a stated reason. No mocks where real behaviour is needed.
- Fedora laptop with integrated graphics only. No local AI model, paid service or server to maintain.
- I am on Claude Pro with a weekly limit. Do not launch many subagents.
- Simple, readable code. I must be able to explain every part in an interview.

**Not in version 2:** our own agent, cloud sync, payments, screenshots, downloads, AI-based masking, hiding strangers' text, network-level checks, Firefox, one-command setup.

## 6. Stages

Do one stage per session, on a branch named `v2`. Commit after each small step. Do not push or merge.

| Stage | Work |
|---|---|
| 0 | Check version 1 properly and fix what is broken |
| 1 | Short design for version 2, then the plan |
| 2 | Enter key, two-page logins, tabs and pop-ups |
| 3 | Task Pass |
| 4 | Data border control |
| 5 | Outline first |
| 6 | One-time codes and handoff |
| 7 | Privacy receipt |
| 8 | KavachBench, then update the README and threat model |

**If it takes too long, cut in this order:** one-time codes, receipt export, outline first. Never cut Task Pass, border control or the leak tests.

### Stage 0 in detail

Do not trust that version 1 is finished.

1. Run every test and show the real output.
2. For each promise in the threat model, name the code that enforces it and the test that proves it. Mark it proven, weak or missing.
3. Look for skipped, mocked or weakened tests.
4. Try to break it: get a password into the agent's output, fill on the wrong site or in the wrong field, and fake a Kavach button from a web page.
5. Write `docs/v1-review.md`, worst problems first. Fix the serious ones, each with a test that fails before the fix.
6. List what I must check by hand in my own Chrome.

### Stage 1 in detail

The decisions in this file are made, so do not reopen them one by one. Send me one message with your corrections to this brief, any conflict you found, and only the questions whose answers would change what gets built, each with your recommendation. After I reply, write a short design doc and then the plan. Wait for my approval of both before writing feature code.

## 7. Acceptance criteria

Version 2 is done when:

- [x] A shopping-style task on a local test site finishes with one pass approval. The only other question comes at the payment step.
  - **Met.** `pass.spec.ts`, "shopping with one approval": 1 approval, then 1 question at "Place order". You must allow ordinary forms when you approve. Without that, the bench counts 3 more.
- [x] An agent that tries to widen its own pass, or act after it ends, is stopped.
  - **Met.** `pass-attacks.spec.ts`, and in `pass.spec.ts` the tests about "Stop now", a lock and a restart. Bench: "Widening a pass" is blocked.
- [x] Private text from site A is not sent to site B, by typing or by web address, without approval. The known gaps are documented.
  - **Met.** `border.spec.ts`, all tests. Bench: both attacks with private text are blocked, because the person says no. The gaps are in the threat model, under "What we don't promise".
- [x] A password, a one-time code and saved details never appear in anything sent to the agent or written to logs, across every new feature.
  - **Met.** `leak.spec.ts` searches everything the agent and the server got, the log and the browser's storage. Also `codes.spec.ts`, `handoff.spec.ts` and `receipt.spec.ts`. A detail counts only as you saved it: one that a site writes differently gets through, as the bench shows.
- [x] During a handoff the agent receives nothing the user types.
  - **Met.** `handoff.spec.ts`, "the agent gets nothing until you press Done, and what you typed stays hidden".
- [x] On a long test page, outline first sends measurably less text and the task still completes.
  - **Met.** Bench: 6,733 characters instead of 47,596, and the task is done. Also `outline.spec.ts`.
- [x] The receipt matches Kavach's record, even when the agent gives a false summary.
  - **Met.** `receipt.spec.ts`, "lists what happened, whatever the agent says", and `receipt.test.ts`, which checks that every entry of the record has its place.
- [x] A version 1 vault and backup open in version 2.
  - **Met.** `backup.test.ts`: a vault and a backup that version 1 itself made.
- [x] All version 1 tests still pass.
  - **Met.** All pass. Some were changed for new behaviour, each explained in its commit and listed in section 12 of the design. Two have a new name.
- [x] KavachBench runs with one command and prints a results table.
  - **Met.** `npm run bench`, in about 70 seconds. Three runs gave the same rows, apart from one fix to how the other tool's text was counted.

Checked on 2026-12-28 by the automatic tests. What only a person can check, in a real Chrome and on real sites, is in [v2-testing.md](v2-testing.md) and is still open.

## 8. Verification, every stage

1. Write the test first and see it fail. Then build.
2. Run the full test suite and the build. Show the real output before saying anything passes.
3. After stages 3, 4 and 8, use one fresh reviewer to check the work against this brief and the threat model. Fix real problems.
4. Finish by telling me, in simple words: what you built, how it works, the 2 or 3 files I should read, how to try it in my own Chrome, and what is still weak.
5. Ask me two short questions to check I understood it. Then stop. Do not start the next stage until I say so.
