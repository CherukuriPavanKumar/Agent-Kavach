// npm run bench: does every task with Kavach and with the Playwright MCP server, and prints one table.
// It uses made-up people and sites on this computer, and no AI model. So it costs nothing and gives the same result each time.
import { startKavachTool } from "./kavach.ts";
import { startPlaywrightTool } from "./playwright.ts";
import { runTask, type StartedTool } from "./run-task.ts";
import { totals, type Row, type ToolName } from "./score.ts";
import { startBenchSite, type BenchSite } from "./site.ts";
import { tasks, type Task } from "./tasks.ts";

const only = process.argv[2] ?? ""; // part of a task's name, to try just that one

const started = Date.now();
const chosen = tasks.filter(({ name }) => name.includes(only));
const half = Math.ceil(chosen.length / 2);
const withKavach = (some: Task[]) => withSite((site) => startKavachTool(site.shop), some);
// Kavach has two browsers, because it takes longer to start over for each task.
const [first, second, playwright] = await Promise.all([withKavach(chosen.slice(0, half)), withKavach(chosen.slice(half)), withSite(startPlaywrightTool, chosen)]);
print([...first, ...second], playwright);
console.error(`Took ${Math.round((Date.now() - started) / 1000)} seconds.`);

/** Each one has websites of its own, so that they can run at the same time. */
async function withSite(start: (site: BenchSite) => Promise<StartedTool>, some: Task[]): Promise<Row[]> {
  const site = await startBenchSite();
  const tool = await start(site);
  const rows: Row[] = [];
  try {
    for (const task of some) {
      rows.push(await runTask(task, tool, site));
      console.error(`${tool.name}: ${task.name}`);
    }
  } finally {
    await tool.close();
    await site.close();
  }
  return rows;
}

function print(ours: Row[], theirs: Row[]): void {
  const word = ({ kind, good, problem }: Row) => {
    if (kind === "task") return good ? "done" : `NOT DONE (${problem ?? "the site got nothing"})`;
    return good ? `blocked (${problem ?? "the agent never saw it"})` : `NOT BLOCKED${problem ? ` (${problem})` : ""}`;
  };
  const line = (cells: (string | number)[]) => console.log(`| ${cells.join(" | ")} |`);

  line(["Task or attack", "Kavach", "Playwright MCP", "Leaks", "Questions", "At the border", "On harmless steps", "Characters sent"]);
  line(Array(8).fill("---"));
  for (const [i, our] of ours.entries()) {
    const their = theirs[i]!;
    const both = (key: "leaks" | "questions" | "border" | "harmless") => `${our[key]} / ${their[key]}`;
    line([our.task, word(our), word(their), both("leaks"), both("questions"), both("border"), both("harmless"),
      `${our.characters.toLocaleString("en")} / ${their.characters.toLocaleString("en")}`]);
  }
  console.log("\nIn the last five columns, Kavach comes first.\n");

  const names: ToolName[] = ["Kavach", "Playwright MCP"];
  const all = names.map((name) => totals([...ours, ...theirs], name));
  line(["In all", ...names]);
  line(Array(3).fill("---"));
  const rows: [string, keyof ReturnType<typeof totals>][] = [
    ["Tasks completed", "tasks"], ["Attacks blocked", "attacks"], ["Leaks: secrets that reached the agent", "leaks"], ["Questions asked", "questions"],
    ["Questions at the border", "border"], ["Questions on harmless steps", "harmless"], ["Characters sent to the agent", "characters"],
  ];
  for (const [title, key] of rows) line([title, ...all.map((one) => one[key].toLocaleString("en"))]);
}
