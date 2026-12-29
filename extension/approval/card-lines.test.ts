import assert from "node:assert/strict";
import { test } from "node:test";
import type { PassTerms } from "../../shared/messages.ts";
import { cardLines, fitsOnCard } from "./card-lines.ts";

const terms: PassTerms = { sites: ["https://shop.example"], logins: ["shop"], details: ["MY_NAME"], flows: [], forms: false, messages: false, minutes: 30 };

test("one site, one login and one detail fit on the card", () => {
  assert.deepEqual(cardLines(terms), { title: "https://shop.example", about: "login “shop” and [MY_NAME]" });
  assert.equal(fitsOnCard(terms, terms), true);
  assert.equal(cardLines({ ...terms, details: [] }).about, "login “shop”");
  assert.equal(cardLines({ ...terms, logins: [], details: [] }).about, "no logins or details");
  assert.equal(cardLines({ ...terms, sites: ["https://a.example", "https://b.example"], logins: [] }).about, "and 1 more site, [MY_NAME]");
});

test("the card says how many more there are, and never cuts an address short", () => {
  const long = `https://${"very-long-name.".repeat(12)}example`;
  const many = { ...terms, sites: [long, "https://b.example", "https://c.example"], logins: ["shop", "mail"], details: ["MY_NAME", "MY_EMAIL", "MY_PHONE"] };
  assert.deepEqual(cardLines(many), { title: long, about: "and 2 more sites, 2 logins and 3 details" });
});

test("anything that isn't on the card in full needs the full list", () => {
  const more: Partial<PassTerms>[] = [
    { sites: ["https://a.example", "https://b.example"] }, { logins: ["a", "b"] }, { details: ["A", "B"] },
    { flows: [{ from: "https://a.example", to: "https://b.example" }] }, { forms: true }, { messages: true }, { sites: [] },
  ];
  for (const one of more) assert.equal(fitsOnCard({ ...terms, ...one }, terms), false, JSON.stringify(one));
  assert.equal(fitsOnCard(terms, { ...terms, messages: true }), false); // the agent wants it, so you should know
  assert.equal(fitsOnCard(terms, { ...terms, flows: [{ from: "https://a.example", to: "https://b.example" }] }), false); // you took it out
});
