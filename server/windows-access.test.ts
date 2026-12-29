import { test } from "node:test";
import assert from "node:assert/strict";
import { ordinaryOthers } from "./windows-access.ts";

const YOU = "S-1-5-21-1004336348-1177238915-682003330-1001";
const [SYSTEM, ADMINISTRATORS] = ["S-1-5-18", "S-1-5-32-544"];

test("you, the system and its administrators may read the key", () => {
  assert.deepEqual(ordinaryOthers([YOU], YOU), []);
  assert.deepEqual(ordinaryOthers([SYSTEM, ADMINISTRATORS, YOU, YOU], YOU), []);
});

test("nobody else may: not one other account, and no group with ordinary users in it", () => {
  const others = {
    everyone: "S-1-1-0",
    "signed-in users": "S-1-5-11",
    users: "S-1-5-32-545",
    guests: "S-1-5-32-546",
    "another account": `${YOU}2`, // starts like yours
    "the owner, whoever that is": "S-1-3-4",
  };
  for (const [name, sid] of Object.entries(others)) assert.deepEqual(ordinaryOthers([YOU, SYSTEM, sid], YOU), [sid], name);
});
