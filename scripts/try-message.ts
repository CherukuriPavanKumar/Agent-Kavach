// What "npm run try" says at the end. Setup and the panel speak to a real user, whose own Claude Code knows Kavach.
export function tryMessage({ settings, folder }: { settings: string; folder: string }): string {
  return `
────────────────────────────────────────────────────────────
THIS IS A TRIAL: one step is different

Setup and the panel say "Restart Claude Code". Don't do that here:
your own Claude Code doesn't know this Kavach. Instead, keep the
trial's browser open, and run this in a new terminal:

  claude --strict-mcp-config --mcp-config "${settings}"

Then paste the sentence that the panel shows.
────────────────────────────────────────────────────────────

To start over, close the trial's browser and delete ${folder}`;
}
