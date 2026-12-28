# For later

Small problems that were found but not fixed, because they don't mislead the agent badly, leak data or repeat an action.

- **A page that never stops loading** gets `not_answering`, which mentions a message box, although it is only slow. (`/never-ends` on the practice site)
- **A download that doesn't open a page,** such as a link marked `download` or one that a script starts in a hidden frame, isn't noticed. The agent only hears that nothing changed.
- **Codes in six single boxes** aren't typed. The agent has to hand over to you.
- **What you delete letter by letter in your turn** is hidden in each length it had, down to 4 letters. If you type "order status" and erase half of it, the word "order" is hidden on every page until the agent session ends. Forgetting those could leak a text that the page had already taken.
- **A login that a page checks with its own script** gets no `invalid_form`. The agent has to read the page's own message.
- **Sites in the middle of a redirect** after a click aren't in the receipt, only the last one. After `open_page`, the first and the last are.
- **Opening a page while the pass ends** gives `pass_ended`, although the page may have loaded. Opening it again does no harm.
- **Putting back an old Kavach entry in Claude Code** passes its text to Claude's command as a word. If that entry holds a token, other accounts on the computer may see it in the list of running programs for a moment. Claude's command refuses the other way, through its input, inside a Claude Code session.
