# Agent Kavach: design, version 2

Status: approved on 2026-12-27. Changed on 2026-12-28, after you tested version 2 by hand: what you type in your turn is hidden (section 7), and fewer questions about forms (sections 4, 5 and 7).

This builds on the [version 1 design](2026-12-26-agent-kavach-design.md). Anything not mentioned here stays as it is in version 1. The [version 2 brief](../../kavach-v2-brief.md) says what to build and why. Where this document differs from the brief, the user agreed on 2026-12-27.

Items marked **[call]** are details settled while writing. Section 13 lists them for you to check.

## 1. What this is and why

**Give any AI agent a permission slip, not your whole browser.** You approve a task once. Kavach enforces its limits, watches what moves between sites, and shows you afterwards what happened.

**It fails, even if it technically works, if**
- you still press "yes" all the time without reading
- a pass lets through something you would have wanted to stop, and the documents didn't warn you
- you can't explain how a part works

## 2. Approaches considered

| Question | Chosen | Rejected, and why |
|---|---|---|
| Where the pass is enforced | A layer in the extension, around version 1's rules. For a click, a pass can only skip a question that version 1 would ask. | New rules that replace version 1's: tested code would be rewritten. In the server: the agent started that program, so it can't be trusted to hold limits. |
| How text is followed between sites | Exact comparison for public pages, and the cautious rule for private sites | Marking every word: an agent rewrites text, so it would look safer than it is |
| How pop-ups opened by a page's script work | You click the button yourself | The `contentSettings` permission: it also allows changing camera, microphone and cookie settings on every site |

## 3. The order of checks

Every request from the agent goes through these, in the worker, one request at a time:

```
 1 vault locked?            refuse
 2 your turn?               refuse
 3 pass ended?              refuse, unless it asks for a new pass
 4 site outside the pass?   ask to add it
 5 version 1's checks       refuse: wrong site for a login, wrong field, frame, stale ID
 6 border                   ask: text may be moving between sites
 7 click and detail rules   ask, unless the pass covers it
 8 check again, then act
 9 mask the result, write the record, answer
```

A refusal in step 5 is never turned into a question. A password on the wrong site stays refused.

## 4. Task Pass

**The request.** The agent calls `request_pass` with a goal, sites, login names, detail labels, whether it wants to send forms or messages, allowed flows, and a number of minutes (1 to 120, 30 if it gives none **[call]**).

**When the agent asks for one.** Kavach's instructions tell it to do so only when a task needs several steps that Kavach would ask about, such as sending several forms. Then it should set `forms`, so that you get the buttons above. Not for searching, reading or a single login. Without a pass, version 1's rules and the border apply as always. This is advice to the agent and not a limit: whether it follows it changes how often you are asked, never what is allowed. (Changed on 2026-12-28, after you tried Stages 2 to 4.)

**What you see,** in the panel or in Kavach's own window:

```
 The agent asks for a pass
 The agent says it is for: “Buy the blue kettle”    ← marked as the agent's claim

 Sites          https://shop.example
                https://maps.example
 Logins         shop
 Details        MY_NAME: Priya Sharma
 Between sites  Text from https://shop.example may go to https://maps.example
 Time           30 minutes
 Forms          The agent wants to send them without asking you. You choose below.
 Messages       Kavach asks you first.

 Kavach always asks before anything it recognises as paying,
 deleting or changing security settings.
 Kavach can miss a dangerous form that gives no sign of it,
 so allow forms only on sites you trust.
 ▸ Edit
 ─────────────────────────────
 [Approve, and don't ask about ordinary forms]
 [Approve, but ask me before every form]
 [Refuse]                       ← always in view, also while you scroll
```

- **If the agent asks to send forms, you choose with the buttons.** None is chosen for you, and none looks different from the others. If it doesn't ask for that, there is one "Approve", and "Send forms" is a tick in "Edit". (Changed on 2026-12-28: the tick was easy to miss.)

- The summary always says what approving would allow at that moment, also after you have changed something. Only the choice about forms is made by the button itself.
- "Edit" opens the ticks, the box to add a site, the choice about messages (and about forms, if the agent didn't ask), and the time.
- You can untick anything, add a site and change the time before you approve.
- Those two ticks are always off at first. For messages that is so even if the agent asked for them.
- The request stays open for 10 minutes. Each call waits up to 90 seconds, then says `waiting`, and the agent calls again. Meanwhile its other requests are refused **[call]**.
- The agent gets back the terms you approved, so it knows its limits.

**Inside the pass, no question for:** opening and reading its sites, its logins, its details on its sites, the listed flows, and forms or messages if you turned those on.

**Outside it, Kavach asks** and shows only what would be added: one site, one login or one detail. A yes adds only that. A site added later is not covered by the forms and messages choices, because you made those for the first list **[call]**.

**Your details on an added site.** The question lists each detail that the agent could then type on that site, with a tick you can take out. If the agent wants to type an unticked one there, Kavach asks. The other sites keep it.

**The agent is told not to ask for a second pass.** If it needs one more site, login or detail, it just uses it, and Kavach asks you about only that.

**The agent can't widen its pass.** A second `request_pass` during a pass is a question that lists only the additions. Those can be sites, logins and details. The agent can't add forms, messages or more time. For messages and time, you stop the pass and approve a new one. Forms you can allow yourself, at a question about an ordinary form: see section 5.

**Frames.** A frame from another site is read as part of the page it is in, also if that site isn't in the pass. Clicking or typing in it asks to add its site.

**A pass ends** at its time limit, with "Stop now", when the vault locks, when the browser restarts, or when a new agent session starts. An action that is under way is cancelled if it hasn't happened yet.

**After it ends, everything is refused** until you approve a new pass or press "Continue without a pass" in the panel. The refusal tells the agent that you can press that button, so that it doesn't ask for a new pass for something small. This also holds after a lock or a browser restart in the same agent session **[call]**. A new agent session starts under version 1's rules, with one exception.

**"Stop now" counts for every agent session,** new ones included, also after a browser restart. Otherwise an agent could go on by starting a new session. Only a new pass that you approve, or "Continue without a pass", ends it.

## 5. Forms inside a pass

This is where version 2 is weaker than version 1. You agreed to it on 2026-12-27, and the threat model says so.

Version 1's rules decide first. If they don't ask, Kavach asks only for a button whose own words are a danger sign, such as "Update password". If they would ask, the pass skips the question only when **all** of these are true:

- you allowed forms (or "Send messages", for a message)
- the page and the place the form goes to are both among the sites you approved at the start
- it isn't in a frame, because the page around the frame could say what it really does, and the frame can't see that
- the button has a readable label
- there is no danger sign

**Allowing forms during the pass.** If the first point is the only one that is missing, and it isn't a message, the question has a third button: "Don't ask again for ordinary forms in this pass". It sends this form and turns "Send forms" on until the pass ends. So "ordinary" means exactly the forms that the pass would send if you had allowed them at the start, and there is no second list of rules. The button is therefore never there for paying, deleting, security changes, messages, frames, a button without a label, or a site you added later. The worker checks this again when the answer comes. The agent can't ask for it.

A form that only the page's script sends gets the same checks, if the button or field stands in it.

**Danger signs** are looked for in the button's words, the page's title, the headings above and in the form, the text in the form and up to 300 characters before it **[call]**, the form's address, and its fields.

| Sign | On the button | Around it, or in the form's address | Fields |
|---|---|---|---|
| Paying | pay, payment, buy, purchase, order, donate, subscribe, transfer | pay, payment, transfer, card number, cvv, cvc | card number, card code |
| Deleting | delete, remove, deactivate, erase, close account | the same, and "can't be undone", "permanently" | |
| Security | change, update, new or reset, near password, email, phone number or security | the same, and two-factor, 2FA, passkey, recovery | any password field, unless it is a login Kavach filled and version 1 doesn't ask |

**A message** is a click whose words include send, post, publish, reply, share or invite, or a form with a large text box **[call]**. It needs the "Send messages" choice.

Every form and message sent without asking is written in the record, and later listed in the receipt. If nothing more can be logged, the pass ends.

**What this costs.** Version 1 would ask before a delete button labelled "Continue" in a form. Inside a pass with forms on, Kavach asks only if something around it gives it away. In the other direction, "Continue to payment" asks although it doesn't pay yet.

## 6. Border control

**It is always on, with or without a pass.** Ending a pass doesn't switch it off, because the agent still remembers what it read. It ends with the agent session.

**What is checked:** text the agent writes itself, when it goes into a field, and the whole address in `open_page`. The destination is the site of the field, and also every site its form can go to. For an address it is also any other site whose address is written inside it, because the first site may send you on.

**What isn't:** clicking a link or button that is already on the page, because the agent didn't write that. But a page can make a link of what the agent typed or opened, as the preview of an editor does. A link with such text in it is checked. Opening the front page of a site in your pass isn't checked, because you saw that name and approved it **[call]**. Kavach doesn't compare the names of sites the agent wants in a pass.

| Where the agent has read | Rule |
|---|---|
| **A private site** | Kavach asks before any text of the agent goes to another site |
| **Any other site** | Kavach asks only if the text is a copy of something from there |

**A site is private,** from then on, if Kavach logged in there, if you finished a handoff there **[call]**, if a page showed a saved detail or a hidden password, or if it had a "Log out" or "Sign out" button or link, also in a menu that is closed. For a closed menu, only the site of that page or frame counts as private.

**A copy** is any of these, ignoring case and punctuation **[call]**: the whole text, if it has 8 or more characters; 4 or more words in a row; or one word of 5 or more characters with a digit in it, such as an order number. Text that the destination has already shown doesn't count, and of numbers only whole ones. If the agent sends more than 5,000 characters at once, Kavach asks without comparing, because comparing them would hold up "Stop now". In an address, each part of the path, the search and what follows "#" is looked at as a text of its own, but one ordinary word counts only as a value, as in `?name=priyanka`, and not in `/products`. The end of the host name is left out, because it is only the name of the site.

**The question** shows the text in full, where it came from or may have come from, and where it is going. An invisible character is shown as "�". Several fields filled at once are one question. You can say "Yes, this once". Inside a pass you can also allow that direction for the rest of the pass.

**Frames.** A frame from another site counts as that site. A sandboxed frame has no site of its own. What it shows counts as from the site whose page is in it, or as part of the page around it if that wrote it. What is typed into it always counts as leaving the page.

**Labels** such as `[EMAIL_1]` keep version 1's rules. A flow in the pass covers them too.

**What Kavach remembers**
- In memory: the names of the sites that were read, which are private, and the masked text of the others, up to 1 million characters.
- In memory too: what the agent typed and opened, up to 100,000 characters, to find links made of it. Once that is gone, by a lock or a restart or because it was more, every link to another site counts as made of it.
- Locking clears the text but keeps the site names until the agent session ends. A site whose text is gone is treated as private.
- On disk: only the agent session's random ID, and whether it has read anything or had a pass. And whether you pressed "Stop now", which belongs to no session. No site names. After a browser restart in the same session, Kavach therefore asks before every text and every address.

**What this misses,** and the threat model will say so
- Text from a public page that the agent rewrites, translates, encodes, or splits into small pieces. Also a single word without a digit in a longer text or in a host name, a port number, and part of a text in a language that has no spaces between words.
- A private page without any of the signs above, for example in another language, or with a menu that only gets its "Log out" once it is opened.
- Information passed on by which link is clicked or which option is chosen.
- What a page's own scripts send, and a site that sends visitors on without the other address standing in the link with its "//" or "https:". Also a link a page makes of a few short words of the agent.
- Things you can't see in the question, such as unusual spaces or a choice of words that means something else.
- A conversation that is continued in a new agent session. To Kavach it looks new.

## 7. Ordinary sites

**Enter key: `press_enter`.** Takes a field's ID. A page's script gets the key first. If it doesn't stop it, Kavach sends the form, as a browser would. A plain search doesn't ask. Anything else follows the rules for clicking the form's button. Sites that insist on a real key press won't work.

**Two-page logins.** Clicking on after the username doesn't ask if all of these are true:
- Kavach filled the username from a login, on that login's own site
- it is the only field a person could fill in, and the form has no password field
- the form goes to a site that login allows
- the button says only next, continue, log in, sign in or submit
- the title, headings and address have no danger sign

**Tabs.** A tab becomes a Kavach tab if Chrome says a page in a Kavach tab opened it (`webNavigation`). A tab you open yourself never does.
- After the agent's own click, the new tab is used at once. `switch_tab` goes back.
- Any small separate window, and any other tab, such as a sign-in pop-up you opened, is **yours**: the agent isn't told what is in it and can't use it until you press "Done" in the panel. "Keep it private" leaves it out for good. After "Done", the normal rules for its site apply.
- `read_page` lists the open Kavach tabs only when there is more than one.
- A form that would open a new tab still opens in the same one, as in version 1 **[call]**.

**A page that can't be loaded.** `open_page`, `click`, `press_enter` and `read_page` give one of four reasons: the site can't be reached, there is no such address, no safe connection, or too slow (15 seconds). The text is fixed, with nothing from the address, and says to try once more at most. After a click or Enter a form may have arrived although no page came back, so the agent is told to ask you before it does that again. If it was a new tab, the agent goes on in the one it came from. A page cut off halfway gets `cut_off`.

**No page at all.** A download or an empty answer gets `nothing_opened`. Its text is fixed too and names both, because Chrome doesn't tell Kavach which it was. `stillOn` beside it is the address of the page that is still open, masked like every address, and left out if the pass doesn't cover its site. Kavach can't cancel a download without the `downloads` permission, so it tells the agent that a file may have been saved.

**Your turn: `hand_over`.** For passkeys, CAPTCHAs, codes by SMS or email, and anything you prefer to do yourself.
- From then on every request is refused, and Kavach doesn't read the page.
- Only "Done", a lock or a new agent session ends it. It never ends by itself, because you might still be typing. After 10 minutes the agent is told to stop waiting **[call]**.
- What you type is hidden from the agent afterwards, as `[YOU_TYPED_1]`: see below. (Changed on 2026-12-28. Before, Kavach didn't look at it, and a page that repeated it gave it to the agent.)
- The window shows the real address of the site you are on, from Chrome, also when the page sends you on. The agent's reason stands there only as a quote. Where you have no saved login, it warns you not to type a password.
- You can refuse. Then the agent can't ask again in this session until you press "Let the agent ask again" **[call]**.
- From the start of your turn, the site counts as private, and the passwords you saved for it are masked as if Kavach had typed them **[call]**.
- A window you open meanwhile stays yours after "Done", until you release it as usual **[call]**.

**Hiding what you typed in your turn**
- While it is your turn, a small script in every Kavach tab, frames and pop-ups included, reports what a field has in it each time you type. So it works also if the page changes or a window closes before you press "Done". It counts only real key presses and pastes, not what a page's script does. When your turn ends, it stops.
- The worker keeps no readable copy, only a **fingerprint**: a number made from the text and a secret key, which can't be turned back into the text (HMAC-SHA-256). It also keeps the text's length, and how many signs such as "!" stand around it. All of it is in memory only. A lock and a new agent session clear it.
- To hide it, Kavach makes fingerprints of the words on the page with the same key and compares them. Case, spaces, punctuation and accents don't matter, as with your saved details. It works wherever Kavach masks: text, titles, addresses, outlines, tabs and the receipt, on every site.
- **At least 4 letters or digits, and only as whole words [call].** A shorter text, such as "yes", "1" or the 3 digits on a card, would hide half of a page. With 4, a PIN and every code from a text message are hidden.
- If you add to a text that was already there, both the whole and the words you added are hidden. Boxes for one letter each count as one field.
- A field that you only pass through isn't touched. What you delete or replace stays hidden, because the page may have it already.
- Where it overlaps a saved detail or password, all of both is hidden.
- The agent can't have it typed again, because Kavach doesn't have it (`not_kept`).
- For the same reason, the labels of buttons and fields that Kavach remembers between two requests are now fingerprints too. One of them could have your text in it.

**What this misses,** and the threat model says so: a page that shows only a part of what you typed or writes it in another way, text without spaces between words, what you choose or draw instead of type, and typing in the first moment of a page, before the script is there.

**A form the browser won't send.** `invalid_form` has a list of the fields that are wrong, each with its ID and what it must be, such as "It must be an email address". The words are Kavach's own, chosen by what the browser says is wrong. They are never the browser's message or the page's, because a page can write those, and they can have the value in them. If a page checks a login itself, it says so in its text, which the agent reads as always.

**One-time codes** from an authenticator app (TOTP). You save the app's setup key in a login. `{{vault:shop.code}}` types the current code.
- Only on that login's sites, and only into a field that is clearly for a code. Not in a frame from another site.
- The agent never sees the code. Codes Kavach typed are masked like passwords.
- The panel says that keeping codes beside passwords is convenient but weaker.
- Sending the code's form follows the normal rules. If it is the same form as the username and password, it counts as part of that login.
- "Clearly for a code" **[call]** means that the page marks it as `one-time-code`, or that its label or name says so and it takes 6 to 8 characters. A promo, postal or card code doesn't count, and neither do six single boxes. In doubt, the agent hands over to you.

## 8. Outline first

- A masked page over 12,000 characters **[call]** comes back as an outline. Smaller pages come back whole, as now.
- With headings: one entry for each section, with an ID, the heading, its size, and how many links, buttons, fields and forms it has. `read_page` with `section` opens it.
- Without headings: one entry for each part, with its first words and the same counts. `read_page` with `part` works as in version 1.
- The outline is made from the page after masking, so nothing new can slip through.

Settled while building it, on 2026-12-28 **[call]**
- **Kavach still checks the whole page.** A "Log out" button, one of your details or a hidden password in an unopened section makes the site private, and danger signs there count for a click by the same rules as in section 5. But only what was really sent counts as read: the outline's own words do, an unopened section doesn't.
- An outline is at most half as long as the page, and at most 12,000 characters. With too many headings, the smallest are left out, and their text belongs to the bigger heading above them.
- If the headings say less than the parts would, for example one heading over a very long page, the outline is by part.
- If the outline would have only one entry, the page comes back whole, because an outline would only cost an extra call. So a page of up to 30,000 characters without useful headings comes whole.
- Only the page's own headings make sections. What is in a frame belongs to the section it stands in.
- A heading that stands in a line of text counts only at the start of that line, as on Wikipedia. In the middle it doesn't make a section, because splitting the line could hide half an email address from the masking.

What this costs: the agent may not see a warning in a section it didn't open. Kavach's own checks don't depend on that. On a long page, the agent also has to open a section again after a click changed it.

## 9. The receipt

When a pass ends, the panel shows a short summary: the goal, marked as the agent's claim; the sites; where logins and details were used; what was hidden, as counts; what you approved or refused; **every form and message sent without asking**; flows between sites; and what was blocked.

- It is built only from Kavach's own log of the pass.
- It ends with what Kavach can't know: anything the agent did outside Kavach, and what it does with what it read.
- It has label and login names, never values. "Export" saves it as a text file.
- Locking clears it, so a pass that a lock ends shows no receipt.
- It is made each time you look at it, and not when the pass ends. An action that was still under way is then in it too **[call]**.
- An action that the end of the pass or a lock cuts short isn't "blocked", because it may have happened. It has its own list, and the agent gets `stopped_midway`, so that it doesn't pay twice **[call]**.
- Names of sites are masked too, because a site can have one of your details in its name.
- The agent's goal is masked before it is shown, because the agent may have written one of your details in it.
- It stays until a new pass begins, a lock, or "Close".

## 10. KavachBench

`npm run bench` runs about 10 tasks and 5 attacks on local test sites, with Kavach and with the real Playwright MCP, and prints one table: leaks, attacks blocked, tasks completed, questions shown, **border questions shown**, and characters sent.

- The steps are scripted. In an attack the script does what the attacker wants, so the bench measures the tools and not how careful a model is.
- Failures are printed too. The README repeats only what was measured.
- `@playwright/mcp` is the only new package. It is used only here.

## 11. Agent tools

| Tool | Change |
|---|---|
| `open_page`, `click`, `fill` | Same input, new checks |
| `read_page` | Also takes `section`; can return an outline and a list of tabs |
| `press_enter`, `switch_tab`, `request_pass`, `hand_over` | New |

## 12. Changes to version 1

- **Permission:** `webNavigation`. In our check it added no new warning.
- **Vault:** a login may also hold a code key. A version 1 vault and backup open as they are. A version 2 backup with codes won't open in version 1.
- **Tests:** these change, each explained in its commit. No password check gets weaker. The last three weren't in the list you approved. They were found while building Stage 4, and follow from section 6.

| Test | Why it changes |
|---|---|
| offers exactly four tools | There are more tools. The last one, `hand_over`, came with Stage 6. |
| a short summary comes first; forms and messages are off at first; you edit it before you approve; shopping with one approval | If the agent asks to send forms, you choose with buttons instead of a tick. You asked for it on 2026-12-28. Messages are still off at first. |
| with forms off, everything asks as in version 1 | It asks as before. The rule now also says that the form is an ordinary one, for the new button. |
| says so when the browser won't send a form; a form that the browser won't send may still be sent by a script | The refusal now also names the field and what it must be. |
| every refusal is a valid result with its fixed text | It counts the refusals, and there are new ones. Found while building Stage 2, so it wasn't in the list you approved. |
| a link for a new tab stays in the Kavach tab | It now opens a second Kavach tab |
| says so when there is no readable page | A site that is down now gets its own reason instead of "no readable page". You reported it on 2026-12-28. |
| long pages come in parts; one very long text still fits | The first read is an outline. The parts themselves stay the same. |
| the password is nowhere to be found | It needs one extra "yes" to open the other site after a login. Every check stays. |
| one prompt for a whole form, and a yes is remembered until the vault locks | After a lock it needs an extra "yes" to go from one site to the other |
| the same fill is refused on another site, and in another site's page | An extra "yes", because both sites have a page called "login-framed". Every check stays. |
| the record shows exactly what was sent, and locking empties it; locking while a page is being read leaves nothing in memory | The names of the sites that were read stay in memory. The tests check that nothing else does. |

## 13. Calls I made, for you to check

1. A pass lasts 30 minutes unless the agent asks for something else, and at most 120.
2. While you look at a pass request, the agent's other requests are refused.
3. A site added during a pass isn't covered by the forms and messages choices.
4. The agent stays stopped after a lock or restart too, not only after "Stop now" and the time limit.
5. "Nearby text" means the text in the form and up to 300 characters before it. More would ask too often, for example because of a page footer about payments.
6. A form with a large text box counts as a message, so an address form with a "delivery notes" box asks.
7. Opening the front page of a site in your pass isn't checked at the border.
8. A site where you finished a handoff counts as private, because you probably logged in.
9. What counts as a copy: 8 characters, 4 words, or a word with a digit.
10. Forms that open in a new tab stay in the same tab.
11. A handoff never ends by itself. I first said both would stay open for 10 minutes, but giving the agent control while you type would be unsafe.
12. Pages over 12,000 characters come as an outline.
13. What you type in your turn is hidden from 4 letters or digits on. A lower number would hide more words of ordinary pages, and a higher one would miss a PIN.
14. "Don't ask again for ordinary forms in this pass" also sends the form it was asked about.
