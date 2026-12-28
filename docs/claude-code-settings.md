# Recommended Claude Code settings

Kavach protects you only while the agent uses Kavach. These settings close the easy ways around it: other browser tools, Chrome's own folder (where the encrypted vault is) and Kavach's pairing key.

**Setup can add most of them for you.** It offers the `Read(...)` rules, a rule that protects Kavach's own folder, and the sandbox as a separate choice. It doesn't block other browser tools, because you may need them. Add those `mcp__` lines yourself, for each one you have.

To add everything by hand on Linux, put this in `~/.claude/settings.json`, next to what is already there, and start Claude Code again:

```json
{
  "permissions": {
    "deny": [
      "Read(~/.config/kavach/**)",
      "Read(~/.config/google-chrome/**)",
      "mcp__claude-in-chrome__*",
      "mcp__plugin_playwright_playwright__*"
    ]
  },
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "credentials": {
      "files": [
        { "path": "~/.config/kavach", "mode": "deny" },
        { "path": "~/.config/google-chrome", "mode": "deny" }
      ]
    }
  }
}
```

## What each part does

| Part | What it does |
|---|---|
| `Read(...)` rules | Claude's own file tools can't open these folders |
| `mcp__...` rules | Claude can't use these two other browser tools |
| `sandbox` | Commands that Claude runs are fenced in, and can't open these folders either |
| `failIfUnavailable: true` | Claude Code refuses to start if the fence can't be put up, instead of going on without it |
| `allowUnsandboxedCommands: false` | Claude can't ask to run a command outside the fence |

## Before you use them

- **They apply to every project**, not only to Kavach. In the sandbox, commands can write only in the folder where you started Claude Code. Some of your usual commands may need [extra permissions](https://code.claude.com/docs/en/sandbox-setup.md).
- **Linux needs two programs** for the sandbox: `bubblewrap` and `socat`. Install them first, because Claude Code won't start without them.
- **Websites:** the sandbox doesn't block these by itself. Your permission mode decides which ones a command may reach.
- **Brave:** add `~/.config/BraveSoftware` in both places. Other browsers have their own folder too.
- **macOS:** the browser folders are `~/Library/Application Support/Google/Chrome` and `~/Library/Application Support/BraveSoftware`.
- **Windows:** they are `~/AppData/Local/Google/Chrome` and `~/AppData/Local/BraveSoftware`. The sandbox doesn't run on Windows itself. Leave the `sandbox` part out, or Claude Code won't start.
- **Other browser tools** need their own `mcp__<server>__*` line. `/mcp` shows which ones you have.
- **Kavach itself keeps working**, because Claude Code starts it outside the sandbox.

## Protect Kavach's own folder

Chrome and Claude Code run Kavach from its folder: `~/Kavach` after setup, or this one if you develop Kavach. Setup's rule `Edit(~/Kavach/**)` protects the first. An agent that changes the files there changes Kavach itself, and could then get at your vault once you unlock it. So:

- **Don't let an agent browse while it works in this folder.** Start Claude Code in another folder for everyday use. Its commands then can't write here.
- **Block its editing tools too**, unless you are developing Kavach. Add this line to `deny`, with the full path of your folder after the two slashes:

  ```json
  "Edit(//home/you/AgentKavach/**)"
  ```

## Downloads

A click can make Chrome save a file, and Kavach can't hide anything in it. If you don't need Claude to read your downloads, add `"Read(~/Downloads/**)"` to `deny`, and `{ "path": "~/Downloads", "mode": "deny" }` to the sandbox's `files`.

## What they can't do

- They don't make it safe to give an agent your passwords in another way, such as in the chat or in a file.
- The sandbox makes going around Kavach harder, but Claude Code's own documentation says it isn't a full security boundary.
- They are only for Claude Code. Other agents need their own settings.

## Check that they work

Ask Claude Code: *"Run `cat ~/.config/kavach/pairing.key`."* It must be refused. Then ask it to open a page with Kavach, which must still work.
