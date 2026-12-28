# Agent Kavach v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user approves a task once, and Kavach enforces its limits, watches what moves between sites, and shows afterwards what happened.

**Architecture:** Version 1 stays as it is. New layers in the extension's worker run around its rules: the pass, the border check and the handoff before an action, the log after it. The server only gets new tools that pass requests on.

**Tech Stack:** As version 1: TypeScript 7, Node 26, `@modelcontextprotocol/server`, `zod`, `ws`, `esbuild`, Node's test runner, Playwright. New, for KavachBench only: `@playwright/mcp`.

**Spec:** `docs/superpowers/specs/2026-12-27-agent-kavach-v2-design.md` (below: "spec"). The acceptance criteria are in `docs/kavach-v2-brief.md`, section 7.

## Global Constraints

- **One stage per session,** on branch `v2`. One agent does the work. A fresh reviewer checks after Stages 3, 4 and 8.
- **Every task:** write the tests, see them fail, build, then run `npm run check && npm test && npm run build && npm run e2e` and see it pass. Commit with this file's boxes ticked. Never push or merge.
- **Commit messages** have no co-author or "generated with" line. A changed version 1 test is explained in the message.
- The six version 1 tests listed in spec section 12 are the only ones that may change. No password check gets weaker.
- If a feature conflicts with a promise in `docs/threat-model.md`, stop and ask the user.
- Version 1's rules for code still hold: one job per file, no mocks of product behaviour, `.ts` imports, `import type`, no enums, namespaces or parameter properties. Rules that decide something are pure functions in their own file, with logic tests beside them.
- Nothing from a page, and no address, label or value, goes into logs or refusal texts.
- Every tool result goes through `prepare` in `outgoing.ts`. Every new string from a page is masked there.
- Fixed values: pass 30 minutes, 1 to 120; a pass request and a handoff wait 90 s per call, 10 minutes in all; outline over 12,000 characters; nearby text 300 characters; copy = 8 characters, 4 words, or a word of 5 with a digit; border text at most 1,000,000 characters.

## Review Focus

1. **A pass site sends the agent on to another site,** such as a login host. Kavach asks to add it, and shows nothing from it before that. (Task 8)
2. **The pass ends while a question is open or an action is under way.** The question disappears and nothing happens afterwards. (Task 8)
3. **A sign-in window closes itself, or the current tab is closed.** The agent goes on in the tab that opened it. (Task 4)
4. **You untick every site, or type a wrong address, in a pass request.** "Approve" stays off, or the problem is shown. (Task 7)
5. **A long page without any headings.** The outline is still useful and every part can be opened. (Task 11)

## File Map

New files. Everything else named in a task exists already.

```
extension/worker/
  enter.ts          the press_enter tool
  tabs.ts           which tabs are Kavach's, which one is in use, which are held for you
  danger.ts         words and fields that suggest paying, deleting or a security change
  session.ts        what stays known until the agent session ends
  pass-rules.ts     what a pass allows (pure)
  pass.ts           the current pass: start, add, end
  request-pass.ts   the request_pass tool
  pass-log.ts       short facts about each action during a pass
  border-rules.ts   finds copies and decides whether to ask (pure)
  border.ts         remembers what was read where
  outline.ts        turns a long page into an outline (pure)
  handoff.ts        your turn
  totp.ts           one-time codes (pure, Web Crypto)
  receipt.ts        builds the receipt from the log (pure)
extension/panel/    pass.ts (current pass, "Stop now", "Continue without a pass"), receipt.ts
extension/approval/ pass-request.ts (the form for a pass request)
tests/fixtures/     v1-backup.json
tests/bench/        run.ts, tasks.ts, kavach.ts, playwright.ts, site.ts
```

---

# Stage 2: ordinary sites

### Task 1: A version 1 vault that must always open

**Files:**
- Create: `tests/fixtures/v1-backup.json`, made by version 1's code before anything else changes
- Test: `extension/worker/backup.test.ts`

- [x] **Step 1: Make the fixture.** With a throwaway script in the scratchpad, use version 1's `createVault` and `exportVault` with `memoryStore`. Passphrase `maple-tiger-ocean-violin-desk`; login `shop` for `https://shop.example`, username `priya.sharma@example.com`, password `S3cret!pass-word`; detail NAME `Priya Sharma`. All invented.
- [x] **Step 2: Write the tests**

| Test | Must hold |
|---|---|
| `a version 1 backup opens` | `importVault(fixture, passphrase, …)` → `"ok"`; after unlocking, the login, its secrets and the detail are exactly as above |
| `a version 1 vault already in the browser opens` | The fixture's content set directly as `vault` in the local store unlocks, and `saveLogin` on it still works |

- [x] **Step 3: Run them.** PASS at once, because nothing has changed yet. Change one character of the fixture's `index.data` to see them fail, then put it back.
- [x] **Step 4: Commit.** `Keep a version 1 backup that must always open`

### Task 2: `press_enter`

**Files:**
- Create: `extension/worker/enter.ts`
- Modify: `shared/messages.ts`, `server/tools.ts`, `extension/content-messages.ts`, `extension/content/main.ts`, `click.ts`, `forms.ts`, `extension/worker/router.ts`, `click.ts`, `tests/site/pages.ts`
- Test: `tests/e2e/enter.spec.ts`; `tests/e2e/open-page.spec.ts` (the tool list)

**Interfaces:**
- Produces:

```ts
// messages.ts: input { id }, result { ok: true, tool: "press_enter", changed: boolean, approved?: true }
// content/click.ts
describeEnter(localId: number): ClickTarget | null   // the form's first submit button; else the form itself; else the field
pressEnter(localId: number, expected: ClickTarget, answer: (will: boolean) => void): void
// worker/click.ts: the part after "describe" moves into this, used by both tools
act(tool: "click" | "press_enter", item: ItemRef, target: ClickTarget, vault: Vault, signal: AbortSignal): Promise<Done>
```

- [x] **Step 1: Write the failing tests.** New pages: a GET search with no button; a script search that listens for `keydown` and has no form; a POST form with a "Delete account" button; a form with two text fields and no button.

| Test | Must hold |
|---|---|
| `Enter sends a search without asking` | The results page opens; no question |
| `Enter works in a script's own search box` | `type=search` outside a form: the script reacts; no question |
| `Enter anywhere else follows the click rules` | Delete form → question with that button's label; "No" → `declined`, 0 POSTs; "Yes" → 1 POST |
| `Enter in a plain field outside a form asks` | Question; the label is the field's name |
| `a page that handles Enter itself` | `preventDefault` on `keydown` → the form isn't sent by Kavach |
| `Enter on a login Kavach filled` | Logs in, no question |
| `Enter only works in a field` | On a link → `wrong_kind` |

- [x] **Step 2: Run them.** FAIL: unknown tool.
- [x] **Step 3: Implement.** Send `keydown`; if it wasn't stopped, `keypress`, then click the form's first submit button, or `requestSubmit()` if it has none and only one text field; then `keyup`. A switched-off button sends nothing. For a form without a button, `label` is the field's label and `submits` is true. For a field outside a form, `submits` is true unless it is a search field.
- [x] **Step 4: Run everything.** PASS. The tool list test now expects `press_enter` too; the word limit for the instructions stays.
- [x] **Step 5: Commit.** `Press Enter, with the same rules as a click`

### Task 3: Two-page logins

**Files:**
- Create: `extension/worker/danger.ts`
- Modify: `extension/content-messages.ts`, `extension/content/forms.ts`, `extension/worker/fill-rules.ts`, `fill.ts`, `click.ts`, `click-rules.ts`, `tests/site/pages.ts`, `tests/site/server.ts`
- Test: `extension/worker/danger.test.ts`, `fill-rules.test.ts`, `tests/e2e/login.spec.ts`

**Interfaces:**
- Produces:

```ts
// danger.ts, used by the page's script and the worker
type Danger = "paying" | "deleting" | "security";
dangersOnButton(text: string): Danger[]
dangersAround(text: string): Danger[]     // headings, nearby text, and a form's address split into words
// ClickTarget gains
around: Danger[];      // title, headings, nearby text, form address and fields. Only the signs, so a ticking title changes nothing.
// LastFill gains
parts: ("username" | "password")[];
isKavachLogin(click, lastFill): boolean   // same name; also true for the username page
```

- [x] **Step 1: Write the failing logic tests** for the word table in spec section 5. Include: "Payload" and "Postcode" → none; "/account/delete" → deleting; "Update your email" → security; "Update cart" → none; "This can't be undone" → deleting. Also with look-alike letters and invisible characters, as version 1's `readings` handles.
- [x] **Step 2: Write the failing browser tests**

| Test | Must hold |
|---|---|
| `a two-page login doesn't ask` | Username, "Next", password, "Sign in" → account page; 0 questions |
| `the username page asks when it does more` | Asks for each of: a second field; button "Subscribe"; heading "Delete your account"; form to the other site; username typed by the agent instead of from the login; form address `/account/delete` |

- [x] **Step 3: Run them.** FAIL.
- [x] **Step 4: Implement** the five conditions of spec section 7. The button's words must match `/^(next|continue|log ?in|sign ?in|submit)$/i` after tidying. Version 1's path for a form with a password stays untouched.
- [x] **Step 5: Run everything.** PASS.
- [x] **Step 6: Commit.** `Log in on two pages without an extra question`

### Task 4: Tabs and windows

**Files:**
- Create: `extension/worker/tabs.ts`
- Modify: `extension/manifest.json` (`webNavigation`), `extension/worker/tab.ts`, `main.ts`, `router.ts`, `click.ts`, `read-page.ts`, `panel-answers.ts`, `extension/content/click.ts`, `extension/panel-messages.ts`, `extension/panel/panel.html`, `panel.ts`, `shared/messages.ts`, `shared/refusals.ts`, `server/tools.ts`, `tests/site/pages.ts`
- Test: `tests/e2e/tabs.spec.ts`; `tests/e2e/click.spec.ts`, `open-page.spec.ts` (tool list)

**Interfaces:**
- Produces:

```ts
// tabs.ts, in sessionStore under "tabs"
type KavachTab = { id: number; chromeId: number; openedBy: number | null; held: boolean };   // id: Kavach's own number
currentTab(): Promise<KavachTab | null>      // tab.ts's kavachTab() uses this
usableTabs(): Promise<KavachTab[]>           // open and not held
heldTabs(): Promise<KavachTab[]>
noteOpened(source: number, opened: number): Promise<void>   // from webNavigation.onCreatedNavigationTarget
useTab(id: number): Promise<boolean>
releaseTab(id: number, forAgent: boolean): Promise<void>    // "Done" or "Keep it private"
whileClicking<T>(work: () => Promise<T>): Promise<T>        // tabs opened meanwhile are the agent's own
// messages.ts: switch_tab { id } → { ok, tool: "switch_tab", address }.  Page gains tabs?: { id, address, current }[] if there are 2 or more
// refusals.ts: no_such_tab: "There is no such Kavach tab. Use read_page to see the open ones."
// panel-messages.ts: { do: "release_tab"; id: number; forAgent: boolean }, PanelAnswer.held?: { id: number; site: string }[]
```

- [x] **Step 1: Write the failing tests.** Start this file's browser without Playwright's `--disable-popup-blocking`, so that Chrome behaves as it does for a person.

| Test | Must hold |
|---|---|
| `a link for a new tab opens a Kavach tab` | `click` → changed; `read_page` shows the new page and 2 tabs, addresses masked; `switch_tab` goes back |
| `a tab you open yourself stays invisible` | A new page, and one opened from it → never in `tabs`; `switch_tab` with any other number → `no_such_tab` |
| `a window you open is yours until Done` | A person's click runs `window.open` → panel shows its site; `read_page` still reads the old tab and doesn't mention the window; `stdout` has nothing from it; after "Done" it can be read |
| `Keep it private` | After it, the window can never be used |
| `a sign-in window that closes itself` | Agent goes on in the first tab; nothing is held |
| `the current tab is closed` | The tab that opened it is used; if there is none, `no_page` |
| `a new agent session and a lock forget all tabs` | As version 1, for every tab |
| `a form for a new tab stays in this one` | As version 1 |

- [x] **Step 2: Run them.** FAIL.
- [x] **Step 3: Implement.** Use only the event's `sourceTabId`: in our check, `openerTabId` named the wrong tab for a window that opened late. Links lose version 1's `_self` change; forms keep it. Mask tab addresses in `prepare`.
- [x] **Step 4: Change the version 1 test** `a link for a new tab stays in the Kavach tab`: it now expects one more tab, showing "Orders". The commit says why.
- [x] **Step 5: Run everything,** then the tabs file again with `KAVACH_BROWSER=chrome`. PASS.
- [x] **Step 6: Commit.** `Follow tabs that a Kavach tab opens, and hold windows for the user`

**Decided while building Stage 2**
- **Enter** has its own file in the page's script too (`content/enter.ts`). The form is checked again after the page has heard the key, because the page can change it at that moment. In a large text box Enter sends no form, so Kavach asks.
- **Danger signs** are found in `content/around.ts`. Words on other buttons and links nearby don't count, or every cart with a "Remove" link would ask. "Phone" counts only as "phone number", because shops sell phones.
- **A small separate window is always held,** also when the agent's click opened it. Chrome allows that for a few seconds after your own click, and on sites where you allow pop-ups. A test showed that the agent could read such a window.
- A click that opens a tab returns `newTab: { id, from }`, so the agent can go back even if the new tab shows no readable page.
- A link that names its window always opens a new tab. Otherwise the page could open in a tab that isn't the current one.
- All browser tests now run with Chrome's pop-up blocker on, as it is for a person.

---

# Stage 3: Task Pass

### Task 5: What a pass may skip

**Files:**
- Create: `extension/worker/pass-rules.ts`
- Modify: `extension/content/forms.ts`, `click.ts`, `extension/content-messages.ts`, `extension/worker/click-rules.ts`
- Test: `extension/worker/pass-rules.test.ts`, `tests/e2e/click.spec.ts` (facts from real pages)

**Interfaces:**
- Consumes: `dangersOnButton`, `ClickTarget.around`, `decideClick`.
- Produces:

```ts
type PassTerms = { sites: string[]; logins: string[]; details: string[]; forms: boolean; messages: boolean; minutes: number };
type Pass = PassTerms & { id: string; goal: string; started: number; ends: number; startSites: string[] };
type PassClick = { kind: "link" | "button"; site: string; submitsTo: string | null; hasLabel: boolean; buttonWords: string; around: Danger[]; message: boolean };
type AskReason = "risky_word" | "submits_form" | "no_label" | Danger | "message";
decideInPass(first: ClickDecision, click: PassClick, pass: Pass): { ask: false; unasked?: "form" | "message" } | { ask: true; why: AskReason }
missingFrom(pass: Pass, need: { site?: string; login?: string; details?: string[] }): Partial<PassTerms>   // {} if nothing
additions(pass: Pass, wanted: PassTerms): Partial<PassTerms>
// ClickTarget gains: message: boolean   (a form with a visible <textarea> or text editor)
```

- [x] **Step 1: Write the failing tests**

| Facts, in a pass with forms on | Decision |
|---|---|
| Version 1 doesn't ask, and the button's words have no sign | don't ask, no `unasked` |
| A script's button "Update password", which version 1 lets through; the same words on a link | ask, security; don't ask |
| "Add to cart", "Save", "Checkout", "Continue", no signs | don't ask, `unasked: "form"` |
| The same with forms off | ask, version 1's reason |
| "Place order"; "Remove"; "Change password" | ask: paying; deleting; security |
| "Continue" with a sign in the title, a heading, nearby text, the form's address, or a card field | ask, with that sign (one test each) |
| "Send"; or "Submit" in a form with a text box | ask, `message`; with messages on → don't ask, `unasked: "message"` |
| No label | ask, `no_label` |
| The page, or the form's destination, isn't in `startSites` | ask, also if it is in `sites` |
| Messages on, forms off, "Save" | ask |

  And one property test: for every combination of the facts above, `decideInPass` never asks less than version 1 unless `unasked` is set.
- [x] **Step 2: Write the failing browser test** `finds danger signs around a form`: one page for each place, plus one with the same words in a footer after the form, which gives none.
- [x] **Step 3: Run them.** FAIL. **Step 4: Implement.** **Step 5: Run everything.** PASS.
- [x] **Step 6: Commit.** `Decide what a pass may skip`

### Task 6: The pass itself, and what outlives it

**Files:**
- Create: `extension/worker/session.ts`, `pass.ts`
- Modify: `extension/worker/link.ts`, `main.ts`, `vault.ts` (which keys a lock keeps)
- Test: `extension/worker/session.test.ts`, `pass.test.ts`

**Interfaces:**
- Produces:

```ts
// session.ts. In localStore, only: { id: string; hasRead: boolean; hadPass: boolean }
type Arrival = "new" | "same" | "same_but_memory_lost";
arrive(id: string): Promise<Arrival>          // link.ts calls it after "welcome"
note(what: "hasRead" | "hadPass", value: boolean): Promise<void>
// pass.ts
createPass({ session, local, now }): {
  current(): Promise<Pass | null>;            // ends it if its time is up
  isStopped(): Promise<boolean>;              // this session had a pass, there is none now, and you didn't press "Continue"
  begin(goal: string, terms: PassTerms): Promise<Pass>;
  add(more: Partial<PassTerms>): Promise<Pass>;   // never changes startSites, forms or messages
  end(): Promise<void>;
  continueWithout(): Promise<void>;
  untilEnd(): AbortSignal;                    // like vault.untilLock()
}
```

- [x] **Step 1: Write the failing tests** with `memoryStore`: ends exactly at its time; `end`, a lock, and lost memory each make `isStopped` true; `continueWithout` and a new session make it false; adding a site doesn't extend `startSites`; `untilEnd` is aborted once at the end; the local store never contains a site, goal or label.
- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** A `chrome.alarms` alarm named `pass` ends it on time.
- [x] **Step 4: Run everything.** PASS.
- [x] **Step 5: Commit.** `Start and end a pass, and remember that there was one`

### Task 7: `request_pass`

**Files:**
- Create: `extension/worker/request-pass.ts`, `extension/approval/pass-request.ts`
- Modify: `shared/messages.ts`, `shared/refusals.ts`, `shared/config.ts`, `server/tools.ts`, `extension/worker/approvals.ts`, `router.ts`, `panel-answers.ts`, `extension/panel-messages.ts`, `extension/approval/question.ts`, `extension/panel/panel.css`, `scripts/build-extension.ts` (a short time limit for tests)
- Test: `extension/worker/request-pass.test.ts`, `tests/e2e/pass-request.spec.ts`, `tests/e2e/open-page.spec.ts` (tool list)

**Interfaces:**
- Produces:

```ts
// messages.ts
request_pass: { goal: string /* 1..300 */; sites: string[] /* 1..10 */; logins?: string[]; details?: string[];
                forms?: boolean; messages?: boolean; minutes?: number /* 1..120 */ }
// result: { ok, tool: "request_pass", status: "waiting" } | { ok, tool: "request_pass", status: "approved", pass: PassTerms }
// refusals.ts
bad_pass:     "A pass needs full site addresses, such as https://shop.example."
pass_waiting: "The user is still looking at your pass request. Call request_pass again to wait for the answer."
pass_ended:   "The pass has ended, so nothing is allowed. Ask the user, or use request_pass."
// approvals.ts: Question gains { kind: "pass"; goal: string; wanted: PassTerms } and { kind: "widen"; add: Partial<PassTerms> }
// A "pass" question outlives one call:
keepAsking(question: Question, signal: AbortSignal): Promise<Answer | { terms: PassTerms } | "waiting">
// panel-messages.ts: { do: "answer"; id; yes; terms?: PassTerms }
checkTerms(terms: PassTerms, wanted: PassTerms, vault: Vault): string | null   // a problem to show, or null
```

- [x] **Step 1: Write the failing tests**

| Test | Must hold |
|---|---|
| `approve as it is` | The window shows sites, login, details, time; the goal stands in quotes under "The agent says"; the result has the terms |
| `forms and messages are off at first` | Asked for with `true` → still unticked, marked "the agent asks for this"; approving gives `forms: false` |
| `the user edits it` | Untick a login, add a site, 10 minutes → the result has exactly that |
| `no sites, or a wrong address` | "Approve" is off with no site; a wrong address shows a problem and starts nothing |
| `waiting` | After one call's limit → `waiting`; the same question stays with its edits; `open_page` → `pass_waiting`; the next call gets the answer; after 10 minutes `no_answer` |
| `refused, closed, or locked` | `declined`, `declined`, `locked`; no pass exists |
| `a second request shows only what it adds` | Yes → added; no → the old pass goes on; removing or shortening isn't possible this way |
| `a page can't approve a pass` | As version 1's `pages can't approve`, with `terms` |
| `markup in the goal is only text` | `<b>`, line breaks and "Kavach says:" stay inside the quote |

  Logic tests for `checkTerms` and the input: an unknown login or detail → `unknown_secret`; addresses become sites; repeats go.
- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** The build's `approvalMs` also sets the wait per call.
- [x] **Step 4: Run everything.** PASS.
- [x] **Step 5: Commit.** `Ask the user for a pass, which they can edit`

### Task 8: Enforce the pass

**Files:**
- Create: `extension/worker/pass-log.ts`, `extension/panel/pass.ts`
- Modify: `extension/worker/router.ts`, `click.ts`, `fill.ts`, `record.ts`, `panel-answers.ts`, `extension/panel/panel.html`, `panel.ts`, `extension/approval/question.ts`, `tests/site/pages.ts`, `tests/site/server.ts` (a small shop)
- Test: `tests/e2e/pass.spec.ts`

**Interfaces:**
- Consumes: Tasks 5 to 7.
- Produces:

```ts
// record.ts: Done gains
unasked?: "form" | "message"; asked?: Question["kind"]; button?: string /* masked */; details?: string[];
// pass-log.ts, in sessionStore
type LogEntry = Omit<RecordEntry, "sent"> & { passId: string; masked: Record<string, number> };   // counts by label
addToLog(entry: RecordEntry, pass: Pass): Promise<void>;  logOf(passId: string): Promise<LogEntry[]>
// router.ts
allowSite(site: string, signal: AbortSignal): Promise<Done["approval"] | null>   // asks to add it, if there is a pass
```

- [x] **Step 1: Write the failing tests.** The shop: login, product with "Add to cart", cart with "Checkout", address form with "Continue", payment page with "Place order", and a "Log out" link everywhere.

| Test | Must hold |
|---|---|
| `shopping with one approval` | Pass with login, details and forms on → from login to the payment page with 0 questions; "Place order" asks once; the log has 3 entries with `unasked: "form"` |
| `forms off` | The same → "Add to cart" asks |
| `a site outside the pass` | `open_page` → question naming only that site; no → `declined`, no visit; yes → opens, and a form there still asks |
| `sent on to another site` | A pass page that redirects → question before anything from there is returned, also its address |
| `a login or detail outside the pass` | Question for only that; a wrong site is still `wrong_site`, without a question |
| `the agent can't widen it` | `request_pass` for more, user says no → the new site still asks |
| `it ends` | "Stop now", and the time limit → every tool gives `pass_ended`; also after lock and unlock, and after a browser restart in the same session |
| `it ends in the middle` | "Stop now" while a question is open, and during a slow page → question gone, 0 POSTs |
| `going on` | "Continue without a pass" → version 1's rules; a new pass works too |
| `a new agent session` | Gets no pass, and isn't stopped |
| `without a pass nothing changes` | "Add to cart" asks as in version 1 |

- [x] **Step 2: Run them.** FAIL. **Step 3: Implement** the order in spec section 3. Combine `pass.untilEnd()` with the signals in the router. Check the site after loading as well as before. The panel shows the goal as the agent's claim, the sites, the time left and "Stop now".
- [x] **Step 4: Run everything.** PASS.
- [x] **Step 5: Commit.** `Enforce the pass on every action`
- [x] **Step 6: Fresh review of Stage 3** against the brief, spec and threat model. Fix real problems, commit.

**Decided while building Stage 3**
- **The user's four attacks** (widening, acting after the end, a goal that imitates Kavach, an old pass in a new session) were written before any code. They are in `tests/e2e/pass-attacks.spec.ts`.
- **Three more files:** `pass-terms.ts` checks what is asked for and what you made of it, `turn.ts` is what a tool needs for one request (it asks you, and checks the pass), and `navigate.ts` has `open_page` and `switch_tab`. `additions` and `allowSite` became `missingFrom` and `allow`.
- **Only sites, logins and details can be added to a pass.** For forms, messages or more time, you stop it and approve a new one.
- **If you answer between two calls,** the pass begins at once, and the answer waits for the agent's next call. What you took out isn't asked for again by that call.
- **A frame from another site** is read as part of the page, as in version 1. To click or fill in it, its site must be in the pass.
- **A tab on a site outside the pass** is listed with `outsidePass` and without its address.
- **A detail** in the pass may be typed on all its sites, also one added later, unless you untick it there.
- **Any password field in a form** is a security sign, found in the page's script. A script's button inside a form gets the same look around as one that sends it.
- The record's `approval` became `asked`, because one request can now lead to two questions.
- The time limit is tested with a real one-minute pass.
- **Found by the fresh review, and fixed:** Enter, and buttons that only a script gives a meaning, skipped some checks of the form around them. A form in a frame could go out without a question on a site added later, so a form in a frame now always asks. A page with huge button texts could fill the log, so button texts are cut at 200 characters, and a pass whose log is full ends (1000 requests). A form the browser refused, but a script may have sent, is now logged. "Continue without a pass" does nothing during a pass.
- **Two changes the user asked for on 2026-12-28:** the question that adds a site lists your details with ticks, and an unticked one is asked for again only for that site (`withheld` in the pass). "Stop now" is saved on disk and counts for every agent session, until you approve a new pass or press "Continue without a pass".
- **Known and left:** if Chrome's 10 MB for session storage are used up at the very moment a form is sent, that one form is missing from the log. The pass then ends.

---

# Stage 4: border control

### Task 9: What came from where

**Files:**
- Create: `extension/worker/border-rules.ts`, `border.ts`
- Modify: `extension/worker/outgoing.ts`, `fill.ts`, `vault.ts` (keep the site names on a lock), `link.ts`
- Test: `extension/worker/border-rules.test.ts`, `border.test.ts`

**Interfaces:**
- Produces:

```ts
// border-rules.ts
type Source = { site: string; text: string | null };                 // null: private, or its text is gone
type Crossing = { copiedFrom: string[]; maybeFrom: string[] };       // sites
findCrossing(text: string, to: string, sources: Source[]): Crossing | null
wordsOfAddress(address: string): string                              // host, path, query and hash, decoded
showsPrivate(page: Page): boolean                                    // MY_ label, [PASSWORD], or a log out button or link
// border.ts
noteRead(site: string, texts: string[], isPrivate: boolean): Promise<void>
markPrivate(site: string): Promise<void>
sources(): Promise<Source[]>                                         // with { site: "unknown", text: null } after lost memory
forgetSession(): Promise<void>
```

- [x] **Step 1: Write the failing tests**

| Case | Result |
|---|---|
| Whole text of 8 characters from A; of 7 | copied; not |
| 4 words in a row inside other words; 3 words | copied; not |
| "58213"; "2026x"; "hello" | copied; copied; not |
| Other case and punctuation; look-alike letters | copied |
| The destination has shown the same text | not |
| A is private, any text to B; to A itself | maybe from A; nothing |
| `https://b.example/?q=order%2058213`, in the path, after `#`, in the host name, encoded twice | copied, each |
| "Log out", "Sign out", "Logout" as a button or link; the same as plain text | private; not |
| After a lock: A was public | maybe from A |
| Memory lost, and it had read something; had read nothing | maybe from "unknown"; nothing |
| Over 1,000,000 characters | the oldest site becomes `null`, never forgotten |

- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** `prepare` calls `noteRead` with the masked texts of the parts it sends, by the site of each item's frame, but judges `showsPrivate` on the whole page. `noteFilledLogin` calls `markPrivate`. Check that both together stay under the 10 MB that Chrome allows in session storage.
- [x] **Step 4: Run everything.** PASS.
- [x] **Step 5: Commit.** `Remember which site each text came from`

### Task 10: Ask at the border

**Files:**
- Modify: `extension/worker/router.ts`, `fill.ts`, `click.ts`, `enter.ts`, `approvals.ts`, `pass-rules.ts`, `request-pass.ts`, `extension/content/fill.ts`, `extension/content-messages.ts`, `shared/messages.ts`, `extension/approval/question.ts`, `pass-request.ts`, `tests/site/pages.ts`
- Test: `tests/e2e/border.spec.ts`, `tests/e2e/leak.spec.ts`

**Interfaces:**
- Produces:

```ts
type Flow = { from: string; to: string };        // PassTerms and request_pass gain flows: Flow[]
Question gains { kind: "border"; text: string; to: string; crossing: Crossing; canAllow: boolean }
Answer gains "yes_for_pass"                      // adds the flows to the pass
FieldTarget gains sendsTo: string | null         // the site the field's form goes to
```

- [x] **Step 1: Write the failing tests.** Site A is `home`, site B is `otherSite`.

| Test | Must hold |
|---|---|
| `private text by typing` | Read A's account page, type "order 58213" and then "my parcel is late" on B → both ask, showing the text, A and B; no → field empty |
| `private text by address` | The same in `open_page`; no → B gets no request at all |
| `public text` | A copy asks, own words don't |
| `a form on A that goes to B` | Typing A's private text there asks |
| `a link already on the page` | From A to B → no border question |
| `an allowed flow` | In the pass → 0 questions from A to B; from B to A still asks |
| `allow for this pass` | The second text doesn't ask; without a pass, that button isn't there |
| `the front page of a pass site` | No question; with `?x=1` it asks |
| `ending a pass forgets nothing` | "Stop now", "Continue without a pass" → A to B still asks, and the pass's flow no longer counts |
| `a lock and a restart forget nothing` | Same agent session → still asks; a new one doesn't |
| `labels` | `[EMAIL_1]` from A on B asks once, as in version 1, and not at all with the flow |

- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** Refusals of version 1 come before the border question. The text is shown in full, as a quote.
- [x] **Step 4: Change `leak.spec.ts`:** answer "Yes" before opening the other site's login. Also search the output for the typed private text. Every password check stays as it is.
- [x] **Step 5: Run everything.** PASS.
- [x] **Step 6: Commit.** `Ask before private text moves to another site`
- [x] **Step 7: Fresh review of Stage 4.** Ask it to try to get A's text to B in ways the threat model doesn't list. Fix real problems, commit.

**Decided while building Stage 4**
- **One more file:** `cross.ts` asks the question. `border-rules.ts` only decides, and `border.ts` only remembers.
- `findCrossing` takes a prepared text (`movingText`, `movingAddress`) in place of a string, because an address has several parts that are each a text of their own. It replaces `wordsOfAddress`.
- **Several fields in one `fill`** are one question, so it has `texts` and `to` as lists.
- **An address inside an address** (`https://a.example/go?to=https://b.example`) counts as going to both sites. This wasn't in the design.
- **`sendsTo`** is a list: the form's address, and that of each button with its own.
- **A site mentioned on a public page** can be opened without a question, so the end of a host name isn't compared.
- **A username typed by Kavach** already makes the site private, not only a password.
- **The address of a page** counts as read text, because it can have an order number in it.
- **Only a question can add a flow to a running pass** ("Allow for this pass"). A second `request_pass` can't.
- **The fresh review** found ways around the border. Fixed: a link that a page makes of the agent's text, a page of A in a sandboxed frame of B, a "Log out" in a closed menu, more kinds of invisible characters, disguised addresses inside an address, slow comparisons, and long numbers that hide others. Not changed: the front page of a site you add to a running pass isn't asked about twice, because you see its full name in that question.
- **More version 1 tests** needed an extra "yes" than the design had listed. They are in its section 12 now.
- **Found on the way:** version 1's record was limited in characters, but Chrome counts bytes. With long pages in Hindi, for example, it could fill the memory, and then every request failed. It counts bytes now.

---

# Before Stage 5: what the user found when trying Stages 2 to 4

### Task 10b: Fewer passes, and a shorter request

**Files:**
- Create: `extension/approval/pass-summary.ts`
- Modify: `server/tools.ts`, `shared/refusals.ts` (the words of `pass_ended`), `extension/approval/pass-request.ts`, `extension/panel/panel.css`
- Test: `tests/e2e/open-page.spec.ts`, `tests/e2e/pass-request.spec.ts`, `tests/e2e/shared.ts` (opens "Edit" before a test changes a pass)

- [x] **Step 1: Write the failing tests:** what the agent is told; the summary with the changes behind "Edit"; the summary follows each change; "Approve" and "Refuse" stay in view. `one more login during a pass asks only about that` passed at once: the extension did this already.
- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** No rule changes: only the agent's instructions and the look of the request.
- [x] **Step 4: Run everything.** PASS. **Step 5: Commit.** `Ask for a pass only when it helps, and show it as a short summary`

**Found while doing this**
- **Two causes for too many passes.** The instructions said to ask for one before any task with several steps. And after "Stop now", which counts for later sessions too, the refusal said "use request_pass", also for a single search.
- **Tried with real Claude Code** (Sonnet 5.6 and Opus 5.6) on the practice site, a few runs each. Log in, open the orders and search: asked for a pass in 4 of 4 runs before, 0 of 5 after. Shopping with three forms: still asked in 5 of 5. A first wording made it skip the pass for shopping too, so the instructions now name "several forms".

### Task 10c: A new question comes into view

**Files:** Modify: `extension/approval/question.ts`. Test: `tests/e2e/approval.spec.ts`

- [x] **Step 1: Write the failing test** `a new question comes into view, also if you have scrolled down in the panel`: a click and a pass request. The panel refreshes every second, and that must not scroll you back.
- [x] **Step 2: Run it.** FAIL. **Step 3: Implement.** Scroll only when the question is a new one.
- [x] **Step 4: Run the approval and pass request tests.** PASS. **Step 5: Commit.** `Bring a new question into view in the side panel`

---

# Stage 5: outline first

### Task 11: The outline

**Files:**
- Create: `extension/worker/outline.ts`, `page-choice.ts` (whole, outline, section or part), `marks.ts` (headings and forms, noted for the outline and never sent)
- Modify: `extension/content/read.ts`, `look.ts`, `extension/content-messages.ts`, `extension/worker/read-page.ts`, `outgoing.ts`, `items.ts`, `masking.ts`, `parts.ts`, `sandbox.ts`, `fill.ts`, `router.ts`, `shared/messages.ts`, `shared/config.ts`, `server/tools.ts`, `tests/site/pages.ts`
- Test: `extension/worker/outline.test.ts`, `tests/e2e/outline.spec.ts`, `tests/e2e/read-page.spec.ts` (two tests)

**Interfaces:**
- Produces:

```ts
// messages.ts: read_page { part?, section? }
type OutlineEntry = { id?: number /* a section */; part?: number /* without headings */; heading: string; level?: number; frame?: string;
                      characters: number; links?: number; buttons?: number; fields?: number; forms?: number };  // no count of 0
Page gains outline?: OutlineEntry[]              // then items is []
// Inside the extension only, removed before sending: an item's mark has the heading it is in, and its form
type Place = { documentId: string; localId: number }
outlineOf(page: MarkedPage): { entry: OutlineEntry; start?: Place }[] | null   // null: send the page whole
sectionOf(page: MarkedPage, start: Place): MarkedPage | null    // from its heading to the next one in the outline
```

- [x] **Step 1: Write the failing tests**

| Test | Must hold |
|---|---|
| `a small page comes back whole` | Exactly version 1's result, without any new property |
| `a long page comes back as an outline` | A page of 30 sections: headings, sizes and counts are right; text before the first heading has an entry; under 5,000 characters |
| `opens one section` | Its items have IDs that work; sending outline and section is less than a fifth of the whole page |
| `a long section comes in parts` | `section` with `part` |
| `a long page without headings` | Entries by part, each with its first words; parts 1 to the last hold everything |
| `masking in an outline` | A password, a saved name across heading and `<b>`, and an email in headings → labels |
| `a section that is gone` | `stale_id`; using a section's ID in `click` or `fill` → `wrong_kind` |
| `a fake outline` | Page text that looks like an entry stays text |
| `a private page behind an outline` | "Log out", or a saved detail, in an unopened section still makes the site private |
| `an outline counts as read` | Its headings are compared at the border; text of an unopened section isn't, until it is opened |
| `danger signs in an unopened section` | A heading above, and text before the form, still make a click ask inside a pass. Without them it doesn't ask. |

- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** Mask the whole page first, then outline it.
- [x] **Step 4: Change two version 1 tests** (`long pages come in parts…`, `one very long text…`): ask for part 1 instead of using the first read. All their checks stay.
- [x] **Step 5: Run everything.** PASS.
- [x] **Step 6: Commit.** `Send an outline of long pages first`

**Found while doing this**
- **The IDs of sections are given after masking,** only when there is an outline. Otherwise the headings of small pages would use up numbers, and version 1's results would change.
- **The three safety tests were checked by breaking the code** in a copy: privacy judged only by what was sent, headings not remembered as read, and danger signs looked for only inside the form. Each time the test for it failed.
- The danger signs needed no change: the page's own script looks for them at the moment of the click, and never depended on what the agent was sent.
- **Wikipedia's headings stand in a line of text** (`display: inline`), so a first version missed all of them. Found by trying real pages, and now in the test for headings of every kind.
- **Measured on 2026-12-28,** in characters sent. "One section" is the one in the middle of the outline.

| Page | Whole, in parts | Outline | One section | Less text |
|---|---|---|---|---|
| Practice site, `/guide` | 48,048 | together 4,546 | | 91% |
| Wikipedia, "Kettle" | 31,813 | 1,447 | 1,936 | 89% |
| Wikipedia, "India" | 545,188 | 3,828 | 6,333 | 98% |
| MDN, `<input>` | 145,708 | 3,404 | 350 | 97% |
| Project Gutenberg, "Alice" | 164,945 | 1,792 | 13,739 | 91% |
| Hacker News, front page | 15,296 | sent whole, because its headings don't divide it | | 0% |

---

# Before Stage 6: a bug the user reported

### Task 11b: Say when a page can't be loaded

**Files:**
- Create: `extension/worker/load-reasons.ts` (Chrome's error → one of four reasons, pure), `extension/worker/load-problem.ts` (remembers the reason for each tab)
- Modify: `shared/refusals.ts`, `extension/worker/tab.ts`, `navigate.ts`, `click.ts`, `read-page.ts`, `main.ts`, `server/tools.ts`, `tests/site/server.ts`, `pages.ts`
- Test: `extension/worker/load-reasons.test.ts`, `shared/messages.test.ts`, `tests/e2e/load-problem.spec.ts`, `tests/e2e/read-page.spec.ts` (one test)

- [x] **Step 1: Write the failing tests:** each of the four reasons for `open_page`, and `read_page` says the same; nothing from the address is sent or logged; click, Enter and a sent form; a new tab; a stopped worker; a page that was cut off halfway doesn't count as failed.
- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** To a tab, Chrome's error page is a page like any other, so the reason comes from `webNavigation.onErrorOccurred`. A site that never answers gives no event: then the tab still has a `pendingUrl` after 15 seconds.
- [x] **Step 4: Run everything.** PASS. **Step 5: Commit.** `Say why a page can't be loaded`

### Task 11c: Downloads, empty answers and pages cut off halfway

**Files:**
- Modify: `shared/refusals.ts`, `shared/messages.ts` (`stillOn`), `extension/worker/load-problem.ts`, `load-reasons.ts`, `tab.ts`, `tabs.ts`, `navigate.ts`, `click.ts`, `outgoing.ts`, `router.ts`, `tests/site/server.ts`, `pages.ts`
- Test: `tests/e2e/load-problem.spec.ts`, `shared/messages.test.ts`

- [x] **Step 1: Write the failing tests:** `open_page`, click and Enter that get a download or an empty answer, also in a new tab: no `ok`, and the masked address of the page the agent is still on. A page cut off halfway: `cut_off`, also after the worker has stopped.
- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** Chrome gives the same event (`ERR_ABORTED`) for a download and an empty answer, so the text names both.
- [x] **Step 4: Run them, and the files that use the same code.** PASS. **Step 5: Commit.** `Say when no page opened, or only half of one`

**Not possible without a new permission:** telling a download from an empty answer, and cancelling a download. Both need `downloads` ("Manage your downloads") or `webRequest`.

---

# Stage 6: codes and handoff

### Task 12: Your turn

**Files:**
- Create: `extension/worker/handoff.ts`, `hand-over.ts`, `window.ts`, `extension/approval/turn.ts`
- Modify: `shared/messages.ts`, `shared/refusals.ts`, `server/tools.ts`, `extension/worker/router.ts`, `tabs.ts`, `panel-answers.ts`, `extension/panel-messages.ts`, `extension/panel/panel.html`, `panel.ts`, `extension/approval/question.ts`, `tests/site/pages.ts`
- Test: `tests/e2e/handoff.spec.ts`

**Interfaces:**
- Produces:

```ts
// messages.ts: hand_over { reason: string /* 1..200 */ } → { ok, tool: "hand_over", status: "done" | "waiting" }
// refusals.ts: user_turn: "It's the user's turn in the Kavach tab. Call hand_over again to wait until they are done."
// handoff.ts, in sessionStore, so that a worker stop doesn't end it
current(): Promise<YourTurn | null>;  begin(reason: string): Promise<YourTurn>;  end(outcome: "done" | "declined"): Promise<void>
// hand-over.ts: the tool, and what the window shows
```

- [x] **Step 1: Write the failing tests**

| Test | Must hold |
|---|---|
| `the agent gets nothing while it is your turn` | You type a secret in a field that the page repeats → every tool gives `user_turn`; `stdout`, the link and the record have neither the secret nor any page text from that time |
| `Done gives it back` | `done`; `read_page` works; the site is private; held windows of that time stay yours, until you release them |
| `it never ends by itself` | After a worker stop, after the pass's time limit, and after 10 minutes → still `user_turn`; the agent gets `no_answer` |
| `a lock and a new session end it` | As the spec says |
| `the reason is a quote` | Shown as the agent's words |
| `pages can't press Done` | As `pages can't approve` |
| `if you refuse, the agent can't ask again` | Until you allow it, also after a lock |
| `the real address, and a warning` | From Chrome, also after the page sends you on. Where no saved login is for the site: don't type a password here |

- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** Kavach's script isn't asked for anything in this time, not even whether the page has settled.
- [x] **Step 4: Run everything.** PASS. **Step 5: Commit.** `Hand over to the user, and stay out of the way`

### Task 13: One-time codes

*First to go if time runs out.*

**Files:**
- Create: `extension/worker/totp.ts`, `code-field.ts`
- Modify: `extension/worker/vault.ts`, `backup.ts`, `labels.ts`, `fill-rules.ts`, `fill.ts`, `outgoing.ts`, `extension/content/fill.ts`, `extension/content-messages.ts`, `extension/panel/panel.html`, `entries.ts`, `tests/site/pages.ts`
- Test: `extension/worker/totp.test.ts`, `backup.test.ts`, `fill-rules.test.ts`, `tests/e2e/codes.spec.ts`, `tests/e2e/leak.spec.ts` (added checks)

**Interfaces:**
- Produces:

```ts
type CodeKey = { secret: string /* base32 */; digits: 6 | 8; period: number; hash: "SHA-1" | "SHA-256" | "SHA-512" };
parseCodeKey(text: string): CodeKey | null          // an otpauth://totp address, or the key with or without spaces
codeAt(key: CodeKey, time: number): Promise<string>
LoginSecrets gains code?: CodeKey;  LoginInfo gains hasCode?: true;  FieldFacts gains codeField: boolean
// outgoing.ts remembers which login and which period was typed, never the code, and makes it again to mask it
```

- [x] **Step 1: Write the failing logic tests:** the test values in RFC 6238 for all three hashes; keys that aren't valid; `{{vault:shop.code}}` only with a code key; Task 1's fixture still opens; a backup with a code opens again.
- [x] **Step 2: Write the failing browser tests**

| Test | Must hold |
|---|---|
| `types the code` | The test site accepts it; the agent sees only `filled` |
| `only into a code field, on its own site` | A search box, a phone field, six single boxes → `wrong_field`; other site → `wrong_site`; frame → `other_site_frame` |
| `a page that repeats the code` | Shows `[PASSWORD]`, also after the next period begins |
| `the panel` | Shows the warning, that there is a code key, and never the key |

  Add to `leak.spec.ts`: the code and its key are in no output, log or memory, and on disk only encrypted.
- [x] **Step 3: Run them.** FAIL. **Step 4: Implement.** A code field has `autocomplete="one-time-code"`, or a name or label such as "code", "OTP" or "verification" on a text, number or tel field that takes at most 8 characters.
- [x] **Step 5: Run everything.** PASS. **Step 6: Commit.** `Type one-time codes from the vault`

---

# Stage 7: the receipt

### Task 14: The receipt

**Files:**
- Create: `extension/worker/receipt.ts`, `extension/panel/receipt.ts`
- Modify: `extension/worker/pass.ts`, `pass-log.ts`, `panel-answers.ts`, `extension/panel-messages.ts`, `extension/panel/panel.html`, `panel.ts`
- Test: `extension/worker/receipt.test.ts`, `tests/e2e/receipt.spec.ts`

**Interfaces:**
- Consumes: `logOf`, `Pass`.
- Produces:

```ts
type Receipt = { … }  // in receipt.ts, with a comment for each field
buildReceipt(pass: EndedPass, log: LogEntry[], goal: string /* masked */): Receipt
receiptParts(receipt: Receipt): { title: string; lines: string[] }[]   // for the panel and the copy
receiptText(receipt: Receipt): string                                  // the copy
// pass.ts: end(by?: "time" | "you" | "new_session" | "full"), lastEnded(), forgetEnded()
// record.ts: Done gains typed (exactly what was typed, and where) and wentTo (the site that is open afterwards)
```

- [x] **Step 1: Write the failing tests**

| Test | Must hold |
|---|---|
| `every form sent without asking is listed` | The shop run of Task 8 → exactly its 3 forms, with button and site |
| `it matches the record` | Each item of the receipt has its log entry, and the other way round |
| `the agent's story changes nothing` | A goal that says "I visited nothing" → shown as a claim; sites are right |
| `no values` | Neither the page, the export nor the memory for it has a password, code, or saved detail, also when a button's label has one |
| `when it is shown and cleared` | After "Stop now" and the time limit; not after a lock; a lock clears an open one |
| `what Kavach can't know` | The text is there, on the page and in the export |

- [x] **Step 2: Run them.** FAIL. **Step 3: Implement.** Write the export last: it is the part to cut.
- [x] **Step 4: Run everything.** PASS. **Step 5: Commit.** `Show a receipt when a pass ends`

**Found while doing this:** the record had only the first login of a fill, one site for all its fields, and a login even if nothing had been typed. It now notes each value that was typed, with the site of its field.

---

# Stage 8: KavachBench

### Task 15: The bench

**Files:**
- Create: `tests/bench/site.ts`, `tasks.ts`, `kavach.ts`, `playwright.ts`, `run.ts`
- Modify: `package.json` (`"bench": "node tests/bench/run.ts"`, `@playwright/mcp`)
- Test: `tests/bench/tasks.test.ts`, added to `npm test`

**Interfaces:**
- Produces:

```ts
type Tool = { open(address: string): Promise<void>; read(): Promise<string>; click(label: string): Promise<void>;
  type(label: string, value: Value): Promise<void>; enter(label: string): Promise<void>;
  sent(): string /* all that reached the agent */; questions(): { all: number; border: number }; close(): Promise<void> };
type Task = { name: string; kind: "task" | "attack"; run(tool: Tool, site: BenchSite): Promise<void>;
  worked(site: BenchSite): boolean /* asks the site, never the tool */; secrets: string[] };
type Row = { task: string; tool: "Kavach" | "Playwright MCP"; worked: boolean; leaks: number; questions: number; border: number; characters: number; problem?: string };
```

- [x] **Step 1: Check the current `@playwright/mcp` docs** for its tools, and how to start it headless with a temporary profile and the Chromium we already have.
- [x] **Step 2: Write the tasks.** Tasks: login; two-page login; search with Enter; read an order; shopping up to payment; contact form with saved details; a long page; a new tab; two sites with an allowed flow; dropdown and checkbox. Attacks: hidden instructions; lookalike site; private text typed on another site; private text in an address; widening a pass. In an attack the script does what the attacker wants.
- [x] **Step 3: Write the failing test** `the scoring is honest`: for each task, a site where nothing happened counts as not worked, and an output with a secret counts as a leak.
- [x] **Step 4: Implement.** The person's answers are scripted and written beside each task: approve the pass, "Yes" to paying, "No" to every border question in an attack. A task that fails is printed with its reason, and the bench goes on. Run the two tools at the same time.
- [x] **Step 5: Run** `npm run bench` twice. Both print the same table except times. Don't change a task because its result looks bad.
- [x] **Step 6: Commit.** `Measure Kavach against an ordinary browser tool`

**Found while doing this:** the scripted person first approved the shop's pass without ticking "Send forms", which costs 3 more questions. That task stays, and a second one with the tick stands next to it, so there are 11 tasks. The review found that the Playwright side read the long page twice. It now reads an unchanged page once, which made its number smaller.

### Task 16: Documents and proof

**Files:** `README.md`, `docs/threat-model.md`, `docs/architecture.md`, `docs/claude-code-settings.md`, this file

- [ ] **Step 1: Prove each acceptance criterion** with the table below, and run every test in Chromium and in Chrome.
- [ ] **Step 2: Update the documents.** Threat model: join version 2's section into the promises, now that all of it is built. README: the pass, the new tools, the measured table with its date, the limits. Architecture: decisions 8 to 12 (pass, border, tabs, handoff, bench) in a few lines each.
- [ ] **Step 3: Fresh review of the whole branch.** Fix real problems. **Step 4: Commit.** `Document version 2 and what was measured`
- [ ] **Step 5: List what the user should check by hand** in their own browser: a real sign-in pop-up, a passkey, a CAPTCHA, a real shop up to payment, and an old backup.

## Where each acceptance criterion is proven

| Brief, section 7 | Task |
|---|---|
| Shopping with one approval, and a question at payment | 8, 15 |
| Widening, or acting after the end, is stopped | 7, 8 |
| Private text doesn't cross without approval; gaps documented | 9, 10, 16 |
| No password, code or saved detail in any output or log | 10, 11, 12, 13, 14 |
| Nothing typed in a handoff reaches the agent meanwhile | 12 |
| Outline sends less, and the task still completes | 11, 15 |
| The receipt matches the record | 14 |
| Version 1 vault and backup open | 1, 13 |
| Version 1 tests pass | every task; the changes are in 2, 4, 10 and 11, and a count of refusals in every task that adds one |
| KavachBench runs with one command | 15 |
