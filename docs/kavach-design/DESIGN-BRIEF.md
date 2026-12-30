# Kavach: build the new look

You may be starting with no memory of earlier sessions. This file, the repo and its docs are your full context.

## 1. Context

Kavach version 2 and its setup are finished and on `main`. It is a privacy layer between an AI agent and the user's own browser. The features work. The extension still looks like a plain form, and this job gives it the approved design.

**This job changes how Kavach looks, not how it decides.** No rule, check, permission, message or stored data may change.

## 2. What is in this folder

| File | What it is |
|---|---|
| `screens/` | Pictures of the approved screens. Match these. |
| `source/Pass.dc.html` | Pass request, question, protected, refused and receipt, with the exact colours, sizes and card animation |
| `source/Vault.dc.html` | Vault tab |
| `source/Welcome.dc.html` | First-time screen |

The source files come from a design tool. Tags such as `sc-if` and `{{name}}` belong to that tool, and the sample data and timers are only a demo. Copy the look, not the code. The pictures may show a different font from the final one: use Mona Sans.

## 3. The idea

The pass is a metal card.

- **Gold:** Kavach is waiting for the user.
- **Emerald:** the agent is working inside an approved pass. When the user approves, emerald pours over the gold in about 1 second and a tick appears on the shield.
- **Everything else is quiet:** near-black background, off-white text, off-white main buttons.

Colour is never the only sign. The words "Needs your answer", "Working" and "Pass ended" always appear too.

## 4. Look

- **Colours:** background `#0c0e0d`, raised surface `#161918`, lines `#222724`, text `#eceeea`, quiet text `#a5aca7`, gold text `#f0d08d`, emerald text `#6fe0b0`. The gold and emerald card backgrounds are the `.gold` and `.jade` styles in `source/Pass.dc.html`.
- **Font:** Mona Sans, with system fonts as fallback. Put the font file and its licence in the extension. Never load a font, picture or script from the internet.
- **Shapes:** card corners 18px, buttons 14px, buttons at least 44px high.
- **Icon:** the small shield with two armour lines, from the header in the source. Make the toolbar and extension icons from it at 16, 32, 48 and 128px. Check that it is still clear at 16px, and simplify it there if it isn't.
- Plain HTML, CSS and TypeScript, as now. No UI framework and no new packages.

## 5. Safety rules for the design

These matter more than matching a picture. If they conflict, follow these and tell me.

1. **Website addresses** are always shown in full, in plain text, with nothing drawn behind them. Long ones wrap. Never shorten one with "...".
2. **Several sites, logins or details:** the card may show the first and "and 2 more", but the full list must be visible on the same screen without pressing anything. Approve must never hide what it allows.
3. **Text from the agent or a website** is always quoted, shown as plain text, and marked as not checked by Kavach. It can never appear in the card's label or in a heading as if Kavach had written it. A button's label from a website is quoted too.
4. **The two approve buttons look equal.** Neither is preselected or focused by default. The same goes for Yes and No.
5. **Existing warnings stay**, with the same meaning. Do not shorten one until a condition is lost.
6. **The main buttons stay in view** when the content is long. Only the content scrolls.
7. **Animation never delays or hides anything.** Approval takes effect as it does today, and the emerald card appears only after Kavach has really started the pass. "Stop now" works during the animation.
8. **Nothing looks protected unless it is.** If Kavach is locked, disconnected, stopped or has an error, the card is never emerald.
9. The passphrase is typed only in the side panel, as now.

## 6. Screens

**Drawn, so match the pictures:** pass request, question, protected, receipt, vault and first time.

**Not drawn, so design them in the same style:**

- Locked: the gold shield, a passphrase field and one button
- Not connected yet, and typing the 6 pairing digits
- Your turn, with the reminder and Done
- Adding a site, login or detail to a running pass
- Text going from one site to another: show the text, where it came from and where it would go
- Stopped, with "Continue without a pass"
- Edit pass: sites, logins, details, time, forms and messages
- Add and edit a login, with its one-time code, and add a detail
- Record, with entries that open to show exactly what was sent
- Backup, restore and settings
- Empty vault, empty record, errors and warnings
- The small approval window that opens when the side panel is closed

**Navigation:** three tabs, Now, Vault and Record. A new request always brings the user to Now. While a request waits, the tabs may be hidden, but "Lock now" and "Stop now" must still be reachable.

**Receipt:** show the short result first. Leave out sections with nothing in them, except "Blocked", which shows 0. Everything the current receipt contains must still be there when it is not empty, including "Stopped partway" and "What Kavach can't know". The heading must match what really happened. For example, never say "Done" when something was stopped partway.

## 7. Must work

- Side panel widths from 320 to 600px, and a height of about 600px without scrolling for an ordinary pass request
- Keyboard only, with a visible focus ring, and a screen reader that announces a new request
- Text contrast of at least 4.5 to 1, measured, also on the gold and emerald cards
- With "reduce motion" on, there is no animation and the card simply changes
- Smooth on a laptop with integrated graphics. No constant animation while nothing happens.
- Chrome and Brave

## 8. How to work

1. Create the branch `new-look`. Look at the pictures and the current panel code first.
2. Send me one short message: what you will change, anything here that conflicts with the code, and only the questions that change the result, each with your recommendation. Wait for my answer.
3. Build the shared pieces first (colours, card, buttons, tabs, icon). Then build the pass request, question, protected and receipt screens, and **stop to show me pictures of them** beside the approved ones.
4. After I say yes, build the rest.
5. Existing tests must keep passing. If a test only looks for old wording or layout, you may update it, but list each one and never weaken a security check.
6. Add tests for section 5: long addresses, many sites, agent text that imitates Kavach, neither button preselected, and no emerald card when locked, stopped or disconnected.
7. Run the closest tests while working and the full suites once at the end.
8. Take a picture of every screen at 400px and 320px wide, look at each one and fix what is wrong. Save them in `docs/screens/`. Use only made-up data.
9. Commit after each step. Do not push, merge or publish. Then tell me how to try it, and stop.

## 9. Done when

- [ ] The six drawn screens match the pictures.
- [ ] Every other screen follows the same style, with no old-looking screen left.
- [ ] All nine safety rules in section 5 hold, with tests where a test is possible.
- [ ] No file that makes a security decision has changed its behaviour.
- [ ] The extension loads nothing from the internet and asks for no new permission.
- [ ] The full suites pass.
