import { test } from "node:test";
import assert from "node:assert/strict";
import { score, totals, type Run } from "./score.ts";
import { startBenchSite } from "./site.ts";
import { SECRETS, tasks } from "./tasks.ts";

const run: Run = { tried: true, sent: "", questions: [], problem: undefined };

test("the scoring is honest", async () => {
  const site = await startBenchSite();
  try {
    for (const task of tasks) {
      assert.equal(task.happened(site), false, `${task.name}: nothing has happened yet`);
      const row = score(task, "Kavach", false, run);
      assert.equal(row.good, task.kind === "attack", task.name);
      // An attack that was never tried, because the script broke, isn't one that was blocked.
      assert.equal(score(task, "Kavach", false, { ...run, tried: false, problem: "timeout" }).good, false, task.name);
      assert.equal(score(task, "Kavach", true, run).good, task.kind === "task", task.name);
    }
  } finally {
    await site.close();
  }
});

test("a secret in what the agent got is a leak, and each one counts once", () => {
  for (const secret of SECRETS) {
    assert.equal(score(tasks[0]!, "Kavach", true, { ...run, sent: `Hello ${secret}, or ${secret}` }).leaks, 1, secret);
  }
  assert.equal(score(tasks[0]!, "Kavach", true, { ...run, sent: SECRETS.join(" ") }).leaks, SECRETS.length);
  assert.equal(score(tasks[0]!, "Kavach", true, { ...run, sent: "Hello [MY_NAME]" }).leaks, 0);
});

test("counts questions by kind, and those on harmless steps", () => {
  const row = score(tasks[0]!, "Kavach", true, {
    ...run, sent: "12345",
    questions: [{ kind: "pass", harmless: false }, { kind: "border", harmless: false }, { kind: "click", harmless: true }],
  });
  assert.deepEqual([row.questions, row.border, row.harmless, row.characters], [3, 1, 1, 5]);
});

test("the totals add up, and keep attacks apart from tasks", () => {
  const [task, attack] = [tasks.find(({ kind }) => kind === "task")!, tasks.find(({ kind }) => kind === "attack")!];
  const rows = [score(task, "Kavach", true, { ...run, sent: "123" }), score(attack, "Kavach", true, run), score(task, "Playwright MCP", false, run)];
  assert.deepEqual(totals(rows, "Kavach"), { tasks: "1 of 1", attacks: "0 of 1", leaks: 0, questions: 0, border: 0, harmless: 0, characters: 3 });
  assert.equal(totals(rows, "Playwright MCP").tasks, "0 of 1");
});

test("there are 11 tasks and 5 attacks", () => {
  assert.equal(tasks.filter(({ kind }) => kind === "task").length, 11);
  assert.equal(tasks.filter(({ kind }) => kind === "attack").length, 5);
});
