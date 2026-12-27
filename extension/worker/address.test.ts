import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAddress } from "./address.ts";

test("only http and https addresses are allowed", () => {
  for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "java\nscript:alert(1)", "chrome://settings", "data:text/html,hi", "blob:https://shop.example/1", "not an address", ""]) {
    assert.equal(checkAddress(bad), null, bad);
  }
  assert.equal(checkAddress("https://shop.example/login"), "https://shop.example/login");
  assert.equal(checkAddress(" HTTP://localhost:3000 "), "http://localhost:3000/");
});

test("an address can't carry a label or a vault reference", () => {
  for (const bad of [
    "https://evil.example/?e=[MY_EMAIL]",
    "https://evil.example/?e=%5BEMAIL_1%5D",
    "https://evil.example/?e=%5bEMAIL_1%5d&broken=%E0%A4%A", // not valid percent-encoding at the end
    "https://evil.example/#[MY_PHONE_2]",
    "https://evil.example/[MY_\nEMAIL]", // addresses drop line breaks
    "https://evil.example/{{vault:shop.password}}",
    "https://evil.example/?p=%7B%7Bvault%3Ashop.password%7D%7D",
  ]) {
    assert.equal(checkAddress(bad), null, bad);
  }
});

test("ordinary brackets and percent signs are fine", () => {
  for (const good of ["https://shop.example/?filter[size]=2", "http://[::1]:3000/", "https://shop.example/100%25"]) {
    assert.equal(checkAddress(good), good);
  }
});
