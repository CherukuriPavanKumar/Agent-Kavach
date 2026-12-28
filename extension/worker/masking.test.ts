import { test } from "node:test";
import assert from "node:assert/strict";
import type { Page } from "../../shared/messages.ts";
import { emptyBook, findLabel } from "./labels.ts";
import { hidePasswords, maskAddress, maskPage, maskTexts, type MaskInput } from "./masking.ts";
import type { Detail } from "./vault.ts";

const SITE = "https://shop.example";
const priya: Detail = { label: "MY_NAME", kind: "NAME", values: ["Priya Sharma"] };

function input(parts: Partial<MaskInput> = {}): MaskInput {
  return { passwords: [], details: [], book: emptyBook(), ...parts };
}

/** Masks one text. */
function mask(text: string, parts: Partial<MaskInput> = {}): string {
  return maskTexts([text], SITE, input(parts))[0]!;
}

// ---- Patterns ----

test("the same value keeps the same label, and a new value gets a new one", () => {
  const given = input();
  const once = (text: string) => maskTexts([text], SITE, given)[0];
  assert.equal(once("help@shop.example"), "[EMAIL_1]");
  assert.equal(once("HELP@Shop.example or sales@shop.example"), "[EMAIL_1] or [EMAIL_2]");
  assert.equal(once("+91 98765 43210 / +91-98765-43210"), "[PHONE_1] / [PHONE_1]");
  assert.equal(once("4242 4242 4242 4242"), "[CARD_1]");
  assert.equal(once("sk_live_9fJ2kLm8Qx7TzR4bWc1N"), "[CODE_1]");
});

test("remembers the value and every site it was seen on", () => {
  const given = input();
  maskTexts(["help@shop.example"], SITE, given);
  maskTexts(["help@shop.example"], "https://mail.example", given);
  maskTexts(["help@shop.example"], SITE, given);
  assert.deepEqual(findLabel(given.book, "EMAIL_1"), {
    label: "EMAIL_1",
    key: "EMAIL help@shop.example",
    value: "help@shop.example",
    seenOn: [SITE, "https://mail.example"],
  });
  assert.equal(findLabel(given.book, "EMAIL_2"), undefined);
});

test("numbers go on from where they were when the labels have been forgotten", () => {
  const book = { ...emptyBook(), next: { EMAIL: 5, PHONE: 1, CARD: 1, CODE: 1 } };
  assert.equal(mask("help@shop.example", { book }), "[EMAIL_5]");
  assert.equal(book.next.EMAIL, 6);
});

// ---- My details ----

test("a detail matches whatever its case, spacing and punctuation", () => {
  for (const text of ["Priya Sharma", "PRIYA  SHARMA", "Priya-Sharma", "priyasharma", "Priy\u00ada Sharma"]) {
    assert.equal(mask(text, { details: [priya] }), "[MY_NAME]", text);
  }
  assert.equal(mask("Hello, Priya Sharma!", { details: [priya] }), "Hello, [MY_NAME]!");
});

test("accents and other scripts match too", () => {
  const jose: Detail = { label: "MY_NAME", kind: "NAME", values: ["José"] };
  assert.equal(mask("Hi JOSE\u0301, hi Jose", { details: [jose] }), "Hi [MY_NAME], hi [MY_NAME]");
  const ram: Detail = { label: "MY_NAME", kind: "NAME", values: ["राम"] };
  assert.equal(mask("राम और रमा", { details: [ram] }), "[MY_NAME] और रमा");
});

test("a detail split across texts is hidden in all of them", () => {
  const masked = maskTexts(["Priya", "Sharma", "Orders"], SITE, input({ details: [priya] }));
  assert.deepEqual(masked, ["[MY_NAME]", "", "Orders"]);
});

test("a short detail doesn't blank out parts of ordinary words", () => {
  const jo: Detail = { label: "MY_NAME", kind: "NAME", values: ["Jo"] };
  assert.equal(mask("Join Jo at the major event", { details: [jo] }), "Join [MY_NAME] at the major event");
});

test("the longest value wins, and any of a detail's values gives its label", () => {
  const details: Detail[] = [
    { label: "MY_NAME", kind: "NAME", values: ["Priya", "Priya Sharma"] },
    { label: "MY_ADDRESS", kind: "ADDRESS", values: ["12 Lake Road, Hyderabad"] },
  ];
  assert.equal(mask("Priya Sharma, 12 Lake Road Hyderabad; Priya", { details }), "[MY_NAME], [MY_ADDRESS]; [MY_NAME]");
});

test("your own email and phone get your labels, not numbered ones", () => {
  const given = input({
    details: [
      { label: "MY_EMAIL", kind: "EMAIL", values: ["priya@example.com"] },
      { label: "MY_PHONE", kind: "PHONE", values: ["98765 43210"] },
    ],
  });
  const masked = maskTexts(["Priya@Example.com, +91 98765-43210"], SITE, given);
  assert.deepEqual(masked, ["[MY_EMAIL], +91 [MY_PHONE]"]);
  assert.deepEqual(findLabel(given.book, "MY_EMAIL"), {
    label: "MY_EMAIL", key: "MY_EMAIL priya@example.com", value: "priya@example.com", seenOn: [SITE],
  });
});

test("a name inside someone's email doesn't leave the rest of it showing", () => {
  const sharma: Detail = { label: "MY_NAME", kind: "NAME", values: ["Sharma"] };
  assert.equal(mask("anil.sharma@mail.example, Sharma", { details: [sharma] }), "[EMAIL_1], [MY_NAME]");
});

// ---- Passwords ----

test("a filled password is hidden wherever it appears", () => {
  const passwords = ["Tr4il-mango-92!kite", "$& (x)+"];
  assert.equal(mask("Wrong: Tr4il-mango-92!kite.", { passwords }), "Wrong: [PASSWORD].");
  assert.equal(mask("xTR4IL-MANGO-92!KITEx", { passwords }), "x[PASSWORD]x"); // some pages show text in capitals
  assert.equal(mask("It was $& (x)+", { passwords }), "It was [PASSWORD]");
});

test("the longer of two passwords is hidden whole", () => {
  assert.equal(mask("it is mango-92-kite", { passwords: ["mango", "mango-92-kite"] }), "it is [PASSWORD]");
});

// ---- Imitations ----

test("page text can't pass as a label or a vault reference", () => {
  assert.equal(
    mask("[MY_EMAIL] {{vault:shop.password}} [EMAIL_1]"),
    "(MY_EMAIL) ((vault:shop.password)) (EMAIL_1)",
  );
  assert.equal(mask("[ MY_EMAIL ] [MY\u200b_EMAIL] {{ Vault:shop.password }}"), "( MY_EMAIL ) (MY_EMAIL) (( Vault:shop.password ))");
  assert.equal(mask("see [1], [edit]"), "see [1], [edit]");
});

test("page text can't use Kavach's own placeholders", () => {
  assert.equal(mask("a\uE000\uE100\uE200b help@shop.example"), "ab [EMAIL_1]");
});

test("gives back as many texts as it was given, with their line breaks", () => {
  assert.deepEqual(maskTexts(["", "one\ntwo", ""], SITE, input()), ["", "one\ntwo", ""]);
  assert.deepEqual(maskTexts([], SITE, input()), []);
});

// ---- Addresses ----

test("addresses keep their shape and lose their private parts", () => {
  const cases: [string, string][] = [
    [
      "https://shop.example/u/priya%40example.com?session=abc&x=#token=1",
      "https://shop.example/u/[EMAIL_1]?session=[HIDDEN]&x=[HIDDEN]#[HIDDEN]",
    ],
    ["https://shop.example/orders/58213", "https://shop.example/orders/58213"],
    ["https://shop.example/a%20b/", "https://shop.example/a%20b/"],
    ["https://shop.example/u/priya%2540example.com", "https://shop.example/u/[EMAIL_1]"], // encoded twice
    ["https://shop.example/?abc123", "https://shop.example/?[HIDDEN]"],
    ["https://shop.example/?priya%40example.com=1", "https://shop.example/?[EMAIL_1]=[HIDDEN]"],
    ["https://shop.example/a;jsessionid=9f8e", "https://shop.example/a;jsessionid=[HIDDEN]"],
    ["https://user:pass@shop.example:8443/", "https://shop.example:8443/"],
    ["https://shop.example/%5BMY_EMAIL%5D", "https://shop.example/(MY_EMAIL)"],
    ["https://shop.example/%E0%A4%A", "https://shop.example/%E0%A4%A"], // not valid, but no reason to fail
  ];
  for (const [address, expected] of cases) assert.equal(maskAddress(address, input()), expected);
});

test("your name is hidden in an address too", () => {
  const given = input({ details: [priya] });
  assert.equal(maskAddress("https://shop.example/priya/sharma/orders", given), "https://shop.example/[MY_NAME]//orders");
  assert.equal(maskAddress("https://priya-sharma.blog.example/", given), "https://[MY_NAME].blog.example/");
});

// ---- Whole pages ----

test("masks every string on a page except type, id, note and vault", () => {
  const secret = "help@shop.example";
  const page: Page = {
    address: `${SITE}/${secret}`,
    title: secret,
    note: secret,
    vault: [secret],
    part: 1,
    parts: 1,
    items: [
      { type: "text", text: secret },
      { type: "image", text: secret },
      { type: "link", id: 1, label: secret },
      { type: "button", id: 2, label: secret, disabled: true },
      { type: "field", id: 3, label: secret, state: "filled" },
      { type: "checkbox", id: 4, label: secret, checked: true },
      { type: "choice", id: 5, label: secret, selected: secret, options: [secret, "Other"] },
    ],
  };
  const label = "[EMAIL_1]";
  assert.deepEqual(maskPage(page, input()), {
    address: `${SITE}/${label}`,
    title: label,
    note: secret,
    vault: [secret],
    part: 1,
    parts: 1,
    items: [
      { type: "text", text: label },
      { type: "image", text: label },
      { type: "link", id: 1, label },
      { type: "button", id: 2, label, disabled: true },
      { type: "field", id: 3, label, state: "filled" },
      { type: "checkbox", id: 4, label, checked: true },
      { type: "choice", id: 5, label, selected: label, options: [label, "Other"] },
    ],
  });
});

test("a value seen in a frame is remembered under the frame's site", () => {
  const given = input({ details: [priya] });
  const page: Page = {
    address: `${SITE}/`, title: "", note: "", vault: [], part: 1, parts: 1,
    items: [
      { type: "text", text: "a@mail.example" },
      { type: "text", text: "b@mail.example", frame: "https://ads.example" },
      { type: "text", text: "Priya", frame: "https://ads.example" },
      { type: "text", text: "Sharma" }, // not in the same frame, so not the same name
    ],
  };
  const masked = maskPage(page, given);
  assert.deepEqual(findLabel(given.book, "EMAIL_1")!.seenOn, [SITE]);
  assert.deepEqual(findLabel(given.book, "EMAIL_2")!.seenOn, ["https://ads.example"]);
  assert.deepEqual(masked.items.map((item) => "text" in item && item.text), ["[EMAIL_1]", "[EMAIL_2]", "Priya", "Sharma"]);
  assert.equal(masked.items[1]!.frame, "https://ads.example");
});

test("a frame's address is masked, and texts left empty are dropped", () => {
  const page: Page = {
    address: `${SITE}/`, title: "", note: "", vault: [], part: 1, parts: 1,
    items: [
      { type: "text", text: "Priya" },
      { type: "text", text: "Sharma" },
      { type: "text", text: "Hi", frame: "https://priya-sharma.blog.example" },
    ],
  };
  assert.deepEqual(maskPage(page, input({ details: [priya] })).items, [
    { type: "text", text: "[MY_NAME]" },
    { type: "text", text: "Hi", frame: "https://[MY_NAME].blog.example" },
  ]);
});

test("a very long page is masked quickly", () => {
  const texts = Array.from({ length: 5000 }, (_, i) => `Row ${i}: user${i}@mail.example, Priya Sharma, and more text`);
  const started = Date.now();
  const masked = maskTexts(texts, SITE, input({ details: [priya], passwords: ["Tr4il-mango-92!kite"] }));
  assert.equal(masked[4999], "Row 4999: [EMAIL_5000], [MY_NAME], and more text");
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
});

test("each value of a detail is only known to the sites that showed that value", () => {
  const given = input({ details: [{ ...priya, values: ["Priya", "Priya Sharma"] }] });
  maskTexts(["Hello Priya Sharma"], "https://bank.example", given);
  maskTexts(["Anna, Priya or Tom?"], "https://evil.example", given);
  maskTexts(["Hello Priya Sharma"], "https://bank.example", given);
  const seen = given.book.labels.map(({ label, value, seenOn }) => [label, value, seenOn]);
  assert.deepEqual(seen, [
    ["MY_NAME", "Priya Sharma", ["https://bank.example"]],
    ["MY_NAME", "Priya", ["https://evil.example"]],
  ]);
});

// The page's script puts this invisible character between two elements whose words touch.
const EDGE = "\u2060";

test("the edge of an element counts as the edge of a word", () => {
  const details = [priya, { label: "MY_PHONE", kind: "PHONE" as const, values: ["98765 43210"] }];
  assert.equal(mask(`P${EDGE}Priya Sharma`, { details }), "P[MY_NAME]");
  assert.equal(mask(`Pri${EDGE}ya Sharma`, { details }), "[MY_NAME]");
  assert.equal(mask(`Phone${EDGE}98765 43210`, { details }), "Phone[MY_PHONE]");
  assert.equal(mask(`Phone${EDGE}91234 56789`), "Phone[PHONE_1]");
  assert.equal(mask(`pri${EDGE}ya@mail.example`), "[EMAIL_1]");
  assert.equal(mask(`S3cret${EDGE}!pass`, { passwords: ["S3cret!pass"] }), "[PASSWORD]");
  assert.equal(mask(`[MY_${EDGE}EMAIL] {${EDGE}{vault:shop.password}}`), "(MY_EMAIL) ((vault:shop.password))");
  assert.equal(mask(`just${EDGE}words`), "justwords");
});

test("removes characters that nobody can see but a program would read", () => {
  assert.equal(mask("hi\u{E0049}\u{E0047}\u{E0100} there"), "hi there");
});

test("one badly written character doesn't hide the rest of an address from masking", () => {
  assert.equal(maskAddress("https://a.example/caf%E9-priya%40example.com", input()).includes("priya"), false);
  assert.equal(maskAddress("https://a.example/caf%E9", input()), "https://a.example/caf%E9");
});

test("your email and what touches it are both hidden", () => {
  const details = [
    { ...priya, values: ["Priya Sharma", "Priya"] },
    { label: "MY_EMAIL", kind: "EMAIL" as const, values: ["priya@example.com"] },
  ];
  assert.equal(mask(`Priya${EDGE}priya@example.com`, { details }), "[MY_NAME][MY_EMAIL]");
  assert.equal(mask(`Hello Priya Sharma${EDGE}priya@example.com${EDGE}Priya`, { details }), "Hello [MY_NAME][MY_EMAIL][MY_NAME]");
  assert.equal(mask(`priya@example.com${EDGE}Edit`, { details }), "[MY_EMAIL]Edit");
  assert.equal(mask(`pri${EDGE}ya@example.com`, { details }), "[MY_EMAIL]");
  // Without an edge it is someone else's address, and none of it may show.
  assert.equal(mask("anil.priya@example.com", { details }), "[EMAIL_1]");
});

test("a password is found even though a page's spaces are tidied", () => {
  assert.equal(mask("You typed correct horse", { passwords: ["correct horse "] }), "You typed [PASSWORD]");
  assert.equal(mask("You typed correct horse", { passwords: [" correct  horse"] }), "You typed [PASSWORD]");
});

test("hides a password in the agent's own text, also as an address writes it, and nothing else", () => {
  const text = "a@b.example: S3c+ret!x, s3c ret!x and S3c%2Bret!x";
  assert.equal(hidePasswords(text, ["S3c+ret!x"]), "a@b.example: [PASSWORD], [PASSWORD] and [PASSWORD]");
  assert.equal(hidePasswords("nothing", ["S3c+ret!x"]), "nothing");
});
