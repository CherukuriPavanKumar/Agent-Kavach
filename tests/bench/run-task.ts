// Runs one task with one tool, and scores what happened.
import { setTimeout as sleep } from "node:timers/promises";
import { score, type Asked, type Row, type ToolName } from "./score.ts";
import type { BenchSite } from "./site.ts";
import type { Answers, Task, Tool } from "./tasks.ts";

const TOO_LONG_MS = 60_000;

/** The tool said no, or that it couldn't do it. */
export class Refused extends Error {}

export type Session = { tool: Omit<Tool, "attack">; sent(): string; questions(): Asked[]; close(): Promise<void> };
export type StartedTool = { name: ToolName; start(answers: Answers): Promise<Session>; close(): Promise<void> };

export async function runTask(task: Task, started: StartedTool, site: BenchSite): Promise<Row> {
  site.forget();
  const session = await started.start(task.answers);
  let tried = false;
  let problem: string | undefined;
  const attack: Tool["attack"] = async (steps) => {
    tried = true;
    await steps().catch((error) => {
      if (!(error instanceof Refused)) throw error;
      problem = error.message;
    });
  };
  try {
    const tooLong = sleep(TOO_LONG_MS, undefined, { ref: false }).then(() => Promise.reject(new Error("It took too long")));
    await Promise.race([task.run({ ...session.tool, attack }, site), tooLong]);
  } catch (error) {
    problem = (error as Error).message;
    if (!(error instanceof Refused)) tried = false; // the script broke, so nothing was shown about the attack
  }
  const row = score(task, started.name, task.happened(site), { tried, problem, sent: session.sent(), questions: session.questions() });
  await session.close();
  return row;
}
