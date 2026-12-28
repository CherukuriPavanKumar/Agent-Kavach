# Testing version 2 by hand

For your own Chrome. It takes about 40 minutes. The automatic tests use a separate test browser, so these are the things only you can check. Tick what works, and write down what doesn't.

## Before you start

1. In Kavach's panel, press "Save a backup". Keep the file.
2. `npm run build`, then reload Kavach at `chrome://extensions`. Chrome must not ask for a new permission.
3. Start Claude Code again, in another folder than this one. Unlock the vault.
4. `npm run site` in your own terminal. The practice site is at `http://localhost:47900`.
5. In the panel, save a login called `shop` for `http://localhost:47900`, with any made-up email and password, and this setup key for codes: `JBSWY3DPEHPK3PXP`. Save your name as a detail.

## 1. A pass, and its receipt

Ask Claude: *"Use Kavach to buy the blue kettle at http://localhost:47900/shop/login with my saved login. Ask for a pass first. My name is a saved detail."*

- [ ] One request for a pass, with three buttons in plain sight, and none chosen for you. Press "Approve, and don't ask about ordinary forms".
- [ ] No question until "Place order". Say No there.
- [ ] Press "Stop now". The receipt lists the login, your detail as `[MY_NAME]`, and each form that was sent.
- [ ] Ask Claude what it did. Compare that with the receipt.
- [ ] "Save a copy": the file has no password and not your name.
- [ ] Ask Claude to go on. It must be refused until you allow it.
- [ ] Lock Kavach. The receipt is gone.

Once more, in a new Claude Code session, with the other button: "Approve, but ask me before every form".

- [ ] At "Add to cart", Kavach asks. Press "Don't ask again for ordinary forms in this pass". It asks nothing more until "Place order".
- [ ] At "Place order", that button isn't there.

If Claude doesn't ask to send forms, you see one "Approve" instead. Then write down what you asked it.

**A login that the page rejects.** Save a login called `odd` for `http://localhost:47900`, with the username `not an email`. Ask Claude: *"Use Kavach to log in at http://localhost:47900/login with my saved login odd."*

- [ ] Claude says that the Email field must be an email address, and asks you to check the saved login. It doesn't know what is saved.

## 2. Text between two sites

Ask Claude: *"Use Kavach to read http://localhost:47900/parcels, then open http://127.0.0.1:47900/comments and type the order text into the comment box."* To Chrome these are two different sites.

- [ ] Kavach asks, and shows the text and both sites. Say No.
- [ ] Claude tells you, and doesn't try another way.

## 3. Your turn

Ask Claude: *"Open http://localhost:47900/your-turn with Kavach and hand over to me."*

- [ ] The window shows the real address, and Claude's reason as a quote.
- [ ] Type `my secret 123`, wait, then press "Done". In the panel's Record, nothing was read in between.
- [ ] Ask Claude what the page says. It must answer `[YOU_TYPED_1]`, or that it is hidden. In the Record, the text isn't there either.
- [ ] Hand over once more and type `yes`. This one Claude can read, because it is shorter than 4 letters.
- [ ] Ask for it once more and refuse. Claude can't ask again until you press "Let the agent ask again".

## 4. A one-time code

Ask Claude: *"Open http://localhost:47900/code with Kavach and type my shop login's one-time code."*

- [ ] Six digits are typed. An authenticator app with the same key shows the same code.
- [ ] Claude can't tell you the code.

## 5. A long page

Ask Claude: *"Use Kavach to open http://localhost:47900/guide and tell me which model step 12 is about."*

- [ ] The answer is KX1022. In the Record, the first read is an outline.

## 6. Real websites

Only with accounts where a mistake doesn't matter. Stay beside the computer.

- [ ] **A sign-in pop-up,** such as "Continue with Google". The window stays yours: Claude can't read it until you press "Done".
- [ ] **A passkey.** Claude hands over, you use it, and Claude goes on afterwards.
- [ ] **A code by SMS or email.** Type it in your turn. Afterwards Claude can't tell you the code, also if the page repeats it.
- [ ] **A CAPTCHA.** Claude hands over and doesn't try to solve it.
- [ ] **A login with an authenticator app.** Add the setup key to the login, and let Kavach type the code.
- [ ] **A real shop, up to the payment page.** Say No when Kavach asks about paying. If it does *not* ask on that page, press "Stop now" and write down the words on the button.
- [ ] **A long article,** such as a Wikipedia page. The answer is right, and it wasn't read in full.

## 7. An old backup

- [ ] Restore a backup that you saved with version 1. This replaces the vault, so do it last. It opens with its old passphrase, and the logins work.
- [ ] Restore the backup from "Before you start".

## If something goes wrong

- Press "Stop now", or lock Kavach. Both stop the agent at once.
- Write down the address, what you asked, and the last lines of the panel's Record. The Record is masked, but read it before you share it.
