import assert from "node:assert/strict";
import { test } from "node:test";
import { addressPieces } from "./address-pieces.ts";

test("an address may only break after a dot", () => {
  assert.deepEqual(addressPieces("It goes to https://the-internet.herokuapp.com:8443, another site"), [
    "It goes to ",
    ["https://the-internet.", "herokuapp.", "com:8443"],
    ", another site",
  ]);
});

test("nothing of a text is lost or changed", () => {
  for (const text of ["", "No address", "https://a.example", "a https://a-b.example/x-y.z?q=1. b http://localhost:1, “https://c.example”", "https://", "https://..a"]) {
    assert.equal(addressPieces(text).flat().join(""), text);
  }
});
