import assert from "node:assert/strict";
import { test } from "node:test";
import { belowText } from "./below.ts";

test("the line says what is out of view", () => {
  assert.equal(belowText(["text", "site", "site"], ["site", "site", "site"]), "3 more sites below");
  assert.equal(belowText(["site"], ["site"]), "1 more site below");
  assert.equal(belowText(["site"], ["login", "login"]), "2 logins below"); // you haven't seen one yet
  assert.equal(belowText(["site"], ["site", "login"]), "1 more site and 1 login below");
  assert.equal(belowText(["site"], ["site", "site", "login", "detail", "detail", "time", "note"]), "2 more sites, 1 login and more below");
  assert.equal(belowText(["detail"], ["time", "forms"]), "The time and forms below");
  assert.equal(belowText(["text"], ["note"]), "1 note below");
  assert.equal(belowText(["text"], ["text", "note", "site", "warning"]), "1 warning, 1 note and more below"); // the warning always first
  assert.equal(belowText(["text"], ["text", "text"]), "More text below"); // paragraphs aren't counted
});

test("there is no line when everything is in view", () => {
  assert.equal(belowText(["site", "note"], []), "");
});
