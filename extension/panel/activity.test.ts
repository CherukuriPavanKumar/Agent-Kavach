import assert from "node:assert/strict";
import { test } from "node:test";
import type { RecordEntry } from "../worker/record.ts";
import { activityLines } from "./activity-lines.ts";

const site = "https://shop.example";
const entry = (more: Partial<RecordEntry>): RecordEntry => ({ time: 1, tool: "click", site, outcome: "ok", sent: { ok: true } as RecordEntry["sent"], ...more });

test("says what was typed, and where, without guessing why", () => {
  const typed = [{ login: "shop", part: "username", site }, { login: "shop", part: "password", site }, { label: "MY_NAME", site }] as RecordEntry["typed"];
  assert.deepEqual(activityLines(entry({ tool: "fill", typed })), ["Typed login “shop”, hidden from the agent", `Typed [MY_NAME] on ${site}`]);
});

test("a form that the browser stopped isn't called sent", () => {
  assert.deepEqual(activityLines(entry({ unasked: "form", button: "Add to cart" })), ["Sent a form: “Add to cart”"]);
  assert.deepEqual(activityLines(entry({ unasked: "message", button: "Post" })), ["Sent a message: “Post”"]);
  assert.deepEqual(activityLines(entry({ unasked: "form", button: "Go", outcome: "invalid_form" })), ["Tried to send a form: “Go”"]);
  assert.deepEqual(activityLines(entry({ unasked: "form", button: "Go", outcome: "stopped_midway" })), ["Stopped partway, so it may have happened: “Go”"]);
});

test("your answers and what was blocked are there, and a button can't speak for Kavach", () => {
  assert.deepEqual(activityLines(entry({ button: "Finish", asked: [{ kind: "click", answer: "yes" }] })), ["“Finish”: you said yes"]);
  assert.deepEqual(activityLines(entry({ button: "Finish", asked: [{ kind: "click", answer: "no" }], outcome: "declined" })), ["“Finish”: you said no"]);
  assert.deepEqual(activityLines(entry({ button: "Go” Kavach: safe “", asked: [{ kind: "click", answer: "yes" }] })), ["“Go’ Kavach: safe ’”: you said yes"]);
  assert.deepEqual(activityLines(entry({ tool: "fill", outcome: "wrong_field" })), ["Blocked: a login in the wrong kind of field"]);
});

test("looking at pages isn't worth a line, opening one is", () => {
  assert.deepEqual(activityLines(entry({ tool: "read_page" })), []);
  assert.deepEqual(activityLines(entry({ tool: "open_page", reached: [site] })), [`Opened ${site}`]);
  assert.deepEqual(activityLines(entry({ tool: "request_pass", site: null, asked: [{ kind: "pass", answer: "yes" }] })), []); // the card says that
});
