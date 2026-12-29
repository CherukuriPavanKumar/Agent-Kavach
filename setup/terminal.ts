// Talks to the user in their terminal.
import { createInterface } from "node:readline/promises";

export type Terminal = {
  say(text?: string): void;
  /** The name of a step, which stands out. */
  heading(text: string): void;
  /** Asks for one of the options, and gives its place in the list. */
  choose(question: string, options: string[]): Promise<number>;
};

export const terminal: Terminal = {
  say: (text = "") => console.log(text),
  heading: (text) => console.log(process.stdout.isTTY && !process.env.NO_COLOR ? `\n\x1b[1m${text}\x1b[0m\n` : `\n${text}\n`),

  async choose(question, options) {
    console.log(`\n${question}`);
    options.forEach((option, i) => console.log(`  ${i + 1}. ${option}`));
    const lines = createInterface({ input: process.stdin, output: process.stdout });
    lines.on("SIGINT", () => {
      console.log("\nStopped. Nothing more was changed. Run setup again to go on from here.");
      process.exit(130);
    });
    try {
      while (true) {
        const answer = Number((await lines.question(`Type a number from 1 to ${options.length}: `)).trim());
        if (Number.isInteger(answer) && answer >= 1 && answer <= options.length) return answer - 1;
      }
    } finally {
      lines.close();
    }
  },
};

/**
 * Whether a person is at the terminal. An agent's commands have no terminal, and Claude Code also marks them.
 * A clever agent can get around this. What it can't do is press "Connect", unlock or approve in Kavach's panel.
 */
export function isPerson(env: NodeJS.ProcessEnv): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY) && !env.CLAUDE_CODE_CHILD_SESSION;
}
