# Recommended Claude Code settings

Kavach protects you only while the agent uses Kavach. These settings close the easy ways around it: other browser tools, Chrome's own folder (where the encrypted vault is) and Kavach's pairing key.

You add them yourself. Put this in `~/.claude/settings.json`, next to what is already there, and start Claude Code again:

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
| `allowUnsandboxedCommands: false` | Claude can't ask to run a command outside the fence |

## Before you use them

- **They apply to every project**, not only to Kavach. In the sandbox, commands can write only in the project folder, and can reach only websites you allow. Some of your usual commands may need [extra permissions](https://code.claude.com/docs/en/sandbox-setup.md).
- **Linux needs two programs** for the sandbox: `bubblewrap` and `socat`. Without them, Claude Code runs commands without a sandbox. `/status` shows a "Sandbox not running" line when that happens.
- **Brave:** add `~/.config/BraveSoftware` in both places. Other browsers have their own folder too.
- **Other browser tools** need their own `mcp__<server>__*` line. `/mcp` shows which ones you have.
- **Kavach itself keeps working**, because Claude Code starts it outside the sandbox.

## What they can't do

- They don't make it safe to give an agent your passwords in another way, such as in the chat or in a file.
- The sandbox makes going around Kavach harder, but Claude Code's own documentation says it isn't a full security boundary.
- They are only for Claude Code. Other agents need their own settings.

## Check that they work

Ask Claude Code: *"Run `cat ~/.config/kavach/pairing.key`."* It must be refused. Then ask it to open a page with Kavach, which must still work.
