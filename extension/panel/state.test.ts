import assert from "node:assert/strict";
import { test } from "node:test";
import type { PanelAnswer } from "../panel-messages.ts";
import type { OpenQuestion } from "../worker/approvals.ts";
import type { Pass } from "../worker/pass-rules.ts";
import { stateOf } from "./state.ts";

const pass = { id: "p" } as Pass;
const question: OpenQuestion = { id: "q", question: { kind: "details", site: "https://shop.example", values: [] } };
const working: PanelAnswer = { status: "connected", vault: "unlocked", stopped: false, pass, declined: false, isNew: false };

test("only a running pass of a connected agent counts as working", () => {
  assert.equal(stateOf(working).name, "working");
  assert.equal(stateOf({ ...working, pass: undefined }).name, "quiet");
});

test("nothing looks protected when Kavach is locked, not connected, stopped, or can't answer", () => {
  assert.equal(stateOf(null).name, "quiet"); // the worker gave no answer
  assert.equal(stateOf({ ...working, vault: "locked" }).name, "quiet");
  assert.equal(stateOf({ ...working, vault: "none" }).name, "quiet");
  for (const status of ["not_paired", "looking", "pairing", "waiting"] as const) assert.equal(stateOf({ ...working, status }).name, "quiet", status);
  assert.deepEqual(stateOf({ ...working, pass: undefined, stopped: true }), { name: "ended", words: "Pass ended" });
  assert.equal(stateOf({ ...working, stopped: true }).name, "ended");
});

test("whatever waits for you comes before the pass that goes on", () => {
  assert.deepEqual(stateOf({ ...working, question }), { name: "asking", words: "Needs your answer" });
  assert.equal(stateOf({ ...working, pairing: { id: "x", step: "connect" } as PanelAnswer["pairing"] }).name, "asking");
  assert.equal(stateOf({ ...working, turn: { id: "t", reason: "", places: [] } }).name, "asking");
});

test("every state says in words what its colour means", () => {
  for (const answer of [null, working, { ...working, question }, { ...working, stopped: true }, { ...working, vault: "locked" as const }]) {
    assert.notEqual(stateOf(answer).words, "");
  }
});
