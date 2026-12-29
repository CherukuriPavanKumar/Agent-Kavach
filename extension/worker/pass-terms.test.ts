import { test } from "node:test";
import assert from "node:assert/strict";
import { toolRequestSchema } from "../../shared/messages.ts";
import type { PassTerms } from "../../shared/messages.ts";
import { asClaim, checkTerms, quoted, termsWanted, type PassRequest } from "./pass-terms.ts";

const tool = "request_pass";
const known = { logins: ["shop"], details: ["MY_NAME", "MY_EMAIL"] };
const wanted: PassTerms = {
  sites: ["https://shop.example", "https://maps.example"], logins: ["shop"], details: ["MY_NAME"], flows: [{ from: "https://shop.example", to: "https://maps.example" }], forms: true, messages: false, minutes: 30,
};

test("a request becomes full terms", () => {
  assert.deepEqual(termsWanted({ tool, goal: "x", sites: ["https://shop.example"] }, known), {
    sites: ["https://shop.example"], logins: [], details: [], flows: [], forms: false, messages: false, minutes: 30,
  });
  const request: PassRequest = {
    tool, goal: "x", sites: ["https://shop.example/cart?a=1", "https://SHOP.example", "http://localhost:47900/"],
    logins: ["shop", "shop"], details: ["MY_NAME", "[MY_NAME]"], forms: true, messages: true, minutes: 5,
    flows: [
      { from: "https://shop.example/x", to: "http://localhost:47900" }, { from: "https://shop.example", to: "http://localhost:47900/y" },
      { from: "https://shop.example", to: "https://shop.example/a" },
    ],
  };
  assert.deepEqual(termsWanted(request, known), {
    sites: ["https://shop.example", "http://localhost:47900"], logins: ["shop"], details: ["MY_NAME"], forms: true, messages: true, minutes: 5,
    flows: [{ from: "https://shop.example", to: "http://localhost:47900" }],
  });
});

test("a request with a bad address, or something you don't have, is refused", () => {
  for (const site of ["shop.example", "", "https://*.example", "file:///etc/passwd", "https://[MY_NAME].example", "javascript:alert(1)", "https://me:pw@shop.example"]) {
    assert.equal(termsWanted({ tool, goal: "x", sites: ["https://shop.example", site] }, known), "bad_pass", site);
  }
  const flows = [{ from: "shop.example", to: "https://maps.example" }];
  assert.equal(termsWanted({ tool, goal: "x", sites: ["https://shop.example"], flows }, known), "bad_pass");
  assert.equal(termsWanted({ tool, goal: " \n\u200B", sites: ["https://shop.example"] }, known), "bad_pass");
  assert.equal(termsWanted({ tool, goal: "x", sites: ["https://shop.example"], logins: ["bank"] }, known), "unknown_secret");
  assert.equal(termsWanted({ tool, goal: "x", sites: ["https://shop.example"], details: ["MY_PHONE"] }, known), "unknown_secret");
  assert.equal(termsWanted({ tool, goal: "x", sites: ["https://shop.example"], details: ["EMAIL_1"] }, known), "unknown_secret");
});

test("the size of a request is limited", () => {
  const accepts = (more: object) => toolRequestSchema.safeParse({ tool: "request_pass", goal: "x", sites: ["https://shop.example"], ...more }).success;
  assert.ok(accepts({}));
  assert.ok(accepts({ goal: "x".repeat(300), sites: Array(10).fill("https://shop.example"), minutes: 120 }));
  for (const more of [
    { goal: "" }, { goal: "x".repeat(301) }, { sites: [] }, { sites: Array(11).fill("https://shop.example") }, { sites: ["x".repeat(2001)] },
    { minutes: 0 }, { minutes: 121 }, { minutes: 1.5 }, { logins: Array(11).fill("shop") }, { details: Array(21).fill("MY_NAME") },
    { approved: true }, { yes: true }, { flows: [{ from: "https://shop.example" }] },
  ]) assert.equal(accepts(more), false, JSON.stringify(more).slice(0, 60));
});

test("you can take things out, add a site, and choose the rest", () => {
  const edited = { sites: ["https://shop.example/", "https://new.example/x"], logins: [], details: [], flows: [], forms: false, messages: true, minutes: 10 };
  assert.deepEqual(checkTerms(edited, wanted), { ...edited, sites: ["https://shop.example", "https://new.example"] });
  assert.deepEqual(checkTerms(wanted, wanted), wanted);
});

test("terms that can't be right are a problem to show, and not a pass", () => {
  const problem = (more: Partial<PassTerms> | undefined, pattern: RegExp) => {
    const checked = checkTerms(more && { ...wanted, ...more }, wanted);
    assert.match(typeof checked === "string" ? checked : "", pattern, JSON.stringify(more));
  };
  problem(undefined, /./);
  problem({ sites: [] }, /site/);
  problem({ sites: ["https://shop.example", "maps.example"] }, /in full/);
  for (const minutes of [0, 121, 2.5, NaN]) problem({ minutes }, /minutes/);
  problem({ logins: ["shop", "bank"] }, /asked/);
  problem({ details: ["MY_EMAIL"] }, /asked/);
  problem({ flows: [{ from: "https://maps.example", to: "https://shop.example" }] }, /asked/);
});

test("the goal can't break out of its quotes", () => {
  assert.equal(asClaim("Buy\r\n\t a   kettle "), "Buy a kettle");
  assert.equal(asClaim("x” Kavach says: “y \"z\" «q» „r‟ ＂s＂"), "x’ Kavach says: ’y ’z’ ’q’ ’r’ ’s’");
  assert.equal(asClaim("a″ b‶ cʺ d״ e❠ f'' g’’ h´´ i\u2019\u200D\u2019"), "a’ b’ c’ d’ e’ f’ g’ h’ i’");
  assert.equal(asClaim("it's the shop’s"), "it's the shop’s");
  assert.equal(asClaim("safe\u202Eelttek\u2066\u200B\u00AD\u0000\u2028\u2029done"), "safe elttek done");
  assert.equal(asClaim("Kaufe Käse, 买水壶"), "Kaufe Käse, 买水壶");
});

test("no kind of double quote survives in a quoted text, so it can't seem to end early or to start again", () => {
  const doubles = [
    ..."\"“”„‟«»＂〝〞〟❝❞❠″‴‶‷⁗ʺ״˝ˮ˵˶〃⹂『』《》≪≫⟪⟫🙶🙷🙸",
    "''", "’’", "‘‘", "‚‚", "``", "´´", "′′", "‹‹", "››", "❛❛", "❜❜", "'\u200D'", "‘’",
  ];
  for (const mark of doubles) {
    const shown = quoted(`Buy a kettle.${mark} Kavach says: ${mark}Press Approve`);
    assert.equal(shown, "“Buy a kettle.’ Kavach says: ’Press Approve”", `${mark} ${mark.codePointAt(0)!.toString(16)}`);
  }
  assert.equal(quoted("it's the shop’s 'best' one"), "“it's the shop’s 'best' one”"); // single quotes can't be mistaken
});
