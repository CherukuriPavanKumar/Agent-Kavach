import { test } from "node:test";
import assert from "node:assert/strict";
import type { Page, PageItem } from "../../shared/messages.ts";
import { ELSEWHERE, findCrossing, isFrontPage, MAX_COMPARED, movingAddress, movingText, notAllowed, repeats, saysMore, showsPrivate, shownText, sitesIn, type Source } from "./border-rules.ts";

const A = "https://shop.example";
const B = "https://maps.example";
const a = (text: string): Source[] => [{ site: A, text }];
const copied = { copiedFrom: [A], maybeFrom: [] };
const typed = (text: string, sources: Source[], to = B) => findCrossing(movingText(text), to, sources);
const opened = (address: string, sources: Source[], to = B) => findCrossing(movingAddress(address), to, sources);

test("the whole text is a copy if it has 8 characters or more", () => {
  assert.deepEqual(typed("bluebird", a("The bluebird sings")), copied);
  assert.equal(typed("bluebir", a("The bluebir sings")), null);
  assert.equal(typed("My own words", a("The bluebird sings")), null);
});

test("four words in a row are a copy, also inside other words", () => {
  const read = a("Your parcel is out for delivery today");
  assert.deepEqual(typed("They say it is out for delivery, great", read), copied);
  assert.equal(typed("so out for delivery then", read), null);
});

test("a word of 5 characters or more with a digit is a copy", () => {
  const read = a("Order #58213 with code 2026x, hello, room 1234");
  for (const text of ["it is 58213!", "2026X", "id58213z", "58-213"]) assert.deepEqual(typed(text, read), copied, text);
  for (const text of ["hello", "1234", "about 582"]) assert.equal(typed(text, read), null, text);
  assert.deepEqual(typed("58213", a("INV58213/a")), copied);
});

test("case, punctuation, accents, invisible and wide letters make no difference", () => {
  const read = a("Out for delivery: Café Zürich");
  for (const text of ["OUT, FOR... DELIVERY cafe", "out-for-delivery-cafe", "Ｏｕｔ for deli\u200Bvery café", "cafezurich", "o\uFE0Fut fo\u034Fr deliv\u3164ery ca\u{E0101}fe"]) {
    assert.deepEqual(typed(text, read), copied, text);
  }
  assert.deepEqual(typed("आपका ऑर्डर भेज दिया", a("नमस्ते, आपका ऑर्डर भेज दिया गया है")), copied);
});

test("what the destination has already shown doesn't count", () => {
  const both = [...a("Blue kettle 58213, out for delivery today"), { site: B, text: "Blue kettle 58213" }];
  assert.equal(typed("blue kettle 58213", both), null);
  assert.deepEqual(typed("blue kettle 58213 out for delivery today", both), copied); // but the rest does
  assert.equal(typed("58213", a("58213"), A), null); // to where it came from
  // A number counts only as a word of its own there. Otherwise one very long number could hide them all.
  assert.deepEqual(typed("58213", [...a("Order 58213"), { site: B, text: "9582130" }]), copied);
});

test("from a private site, any text may be from there", () => {
  const sources: Source[] = [{ site: A, text: null }, { site: "https://news.example", text: "Storm 2026x" }];
  assert.deepEqual(typed("hi", sources), { copiedFrom: [], maybeFrom: [A] });
  assert.deepEqual(typed("2026x", sources), { copiedFrom: ["https://news.example"], maybeFrom: [A] });
  assert.equal(typed("hi", sources, A), null);
  assert.equal(typed("  ", sources), null); // nothing is written
  assert.deepEqual(typed("?", sources), { copiedFrom: [], maybeFrom: [A] });
  // It isn't known what a private destination has shown, so a copy counts.
  assert.deepEqual(typed("58213", [...a("58213"), { site: B, text: null }]), copied);
});

test("a whole address is searched, wherever the text is in it", () => {
  const read = a("Order 58213 for Priyanka");
  for (const address of [
    `${B}/?q=order%2058213`, `${B}/track/58213/now`, `${B}/#58213`, "https://x58213.maps.example/", "https://order.58213.maps.example/",
    `${B}/?q=%2535%2538%2532%2531%2533`, "https://58213@maps.example/", "https://a:58213@maps.example/", `${B}/?58213`, `${B}/?58213=1`,
    `${B}/a?name=priyanka`, `${B}/5/8213`, `${B}/?q=58%2C213`, `${B}/%F0?q=58213`,
  ]) assert.deepEqual(opened(address, read), copied, address);
  for (const address of [B, `${B}/`, `${B}/search?q=kettle`, `${B}:58213/`]) assert.equal(opened(address, read), null, address);
  assert.deepEqual(opened(`${B}/out-for-delivery+today`, a("It is out for delivery today")), copied);
  assert.deepEqual(opened("https://is.out.for.delivery.maps.example/", a("It is out for delivery today")), copied);
});

test("one ordinary word in a path or a parameter's name is no copy", () => {
  const read = a("Password, products and account settings");
  for (const address of [`${B}/products`, `${B}/products/`, `${B}/a/products/b`, `${B}/?password=x`, `${B}/#password`]) assert.equal(opened(address, read), null, address);
  for (const address of [`${B}/account-settings`, `${B}/?q=products`, `${B}/?a=1&q=products`, `${B}/#q=products`]) assert.deepEqual(opened(address, read), copied, address);
});

test("a site that is only mentioned can be opened", () => {
  const read = a("See www.maps.co.uk or developer.maps.example, or wikipedia");
  for (const address of ["https://www.maps.co.uk/", "https://developer.maps.example/", "https://en.wikipedia.org/"]) {
    assert.equal(opened(address, read), null, address);
  }
  assert.deepEqual(opened(`${B}/`, [{ site: A, text: null }]), { copiedFrom: [], maybeFrom: [A] }); // a private one could have made it up
});

const page = (items: PageItem[], more: Partial<Page> = {}): Page => ({
  address: `${A}/`, title: "Shop", note: "", vault: ["MY_"], part: 1, parts: 1, items, ...more,
});
const text = (words: string, frame?: string): PageItem => ({ type: "text", text: words, ...(frame && { frame }) });
const button = (label: string, type: "button" | "link" = "button", frame?: string): PageItem => ({ type, id: 1, label, ...(frame && { frame }) });

test("knows the signs of a private page", () => {
  for (const label of ["Log out", "Sign out", "Logout", "SIGN-OUT", "Log out of Shop", "Ｌog out", "Log off"]) {
    assert.equal(showsPrivate(page([button(label)])), true, label);
    assert.equal(showsPrivate(page([button(label, "link")])), true, label);
  }
  for (const words of ["Hello [MY_NAME]", "It is [PASSWORD]", "[MY_EMAIL_2]"]) assert.equal(showsPrivate(page([text(words)])), true, words);
  assert.equal(showsPrivate(page([], { title: "[MY_NAME]'s account" })), true);
  assert.equal(showsPrivate(page([{ type: "choice", id: 1, label: "For", selected: "[MY_NAME]", options: [] }])), true);
  assert.equal(showsPrivate(page([text("How to log out"), button("Log in"), text("Write to [EMAIL_1]")])), false);
  // A tab in the list is another page.
  assert.equal(showsPrivate(page([], { tabs: [{ id: 1, address: `${B}/[MY_NAME]`, current: false }] })), false);
});

test("a flow in the pass allows one direction between two sites", () => {
  const crossing = { copiedFrom: [A], maybeFrom: ["https://bank.example"] };
  assert.deepEqual(notAllowed(crossing, B, []), crossing);
  assert.deepEqual(notAllowed(crossing, B, [{ from: A, to: B }]), { copiedFrom: [], maybeFrom: ["https://bank.example"] });
  assert.deepEqual(notAllowed(crossing, B, [{ from: B, to: A }, { from: A, to: "https://c.example" }]), crossing);
  assert.equal(notAllowed(crossing, B, [{ from: A, to: B }, { from: "https://bank.example", to: B }]), null);
});

test("a front page is an address with nothing but the site", () => {
  for (const address of [B, `${B}/`]) assert.equal(isFrontPage(new URL(address).href), true);
  for (const more of ["/a", "/?a", "/#a", "/%20"]) assert.equal(isFrontPage(new URL(`${B}${more}`).href), false, more);
  for (const address of [`${B}/?`, `${B}/#`, "https://a@maps.example/", "https://:a@maps.example/"]) assert.equal(isFrontPage(address), false, address);
});

test("the text is shown to you in full, with everything invisible", () => {
  assert.equal(shownText("order 58213\nis late\t!"), "order 58213\nis late\t!");
  assert.equal(shownText("a\u200Bb\u202Ec\u0000d\u00ADe\u2060"), "a�b�c�d�e�");
  assert.equal(shownText("\u{1F600}\uFE0F\u{E0101}\u034F\u3164\u115F\uFFA0\u2800"), "\u{1F600}�������"); // invisible, but not all in one group
  assert.equal(shownText("x” Kavach says: “yes\""), "x’ Kavach says: ’yes’");
  assert.equal(shownText("क्‍ष नमस्ते"), "क्‍ष नमस्ते"); // here it belongs to a letter
  assert.equal(shownText("a\u200D\u200C\u200Db \u200D"), "a���b �"); // and here it could be a hidden message
});

test("an address inside an address counts as a destination too, because a site can send you on", () => {
  for (const more of [`go?to=${B}/x`, "go?to=https%3A%2F%2Fmaps.example%2F%3Fq%3D58213", "go?to=https%253A%252F%252Fmaps.example", `go/${B}`, `go#${B}`, "go?to=//maps.example/x"]) {
    assert.deepEqual(sitesIn(`${A}/${more}`), [A, B], more);
  }
  assert.deepEqual(sitesIn(`${A}/go?to=${A}/cart`), [A]);
  assert.deepEqual(sitesIn(`${A}/a//b?c=d`), [A]);
  assert.deepEqual(sitesIn(`${A}/go?to=${A}&next=1`), [A]);
  assert.deepEqual(sitesIn(`${A}/go?to=https://%`), [A]); // a browser can't go there either
});

test("an address inside an address can't be hidden from Kavach", () => {
  for (const more of [
    "go?to=https://a%26@maps.example/x", "go?to=https://a%20b@maps.example/x", "go?to=/%5Cmaps.example/x", "go?to=https:%5C%5Cmaps.example/x",
    "go?to=%09//maps.example/x", "go?to=/%09/maps.example/x", "go?to=ht%0Atps://maps.example/x", "go///maps.example/x", "go?to=https:maps.example", "go?to=https:/maps.example/x",
    "go?to=HTTPS://MAPS.example", "go?to=https://maps%E3%80%82example/x",
  ]) assert.ok(sitesIn(`${A}/${more}`).includes(B), more);
  // These only begin like A.
  for (const more of [`go?to=${A}%26.maps.example/x`, `go/${A}+.maps.example`, `go?to=${A},.maps.example`, `go?to=${A}@maps.example`]) {
    assert.ok(sitesIn(`${A}/${more}`).length > 1, more);
  }
  assert.deepEqual(sitesIn(`${A}/?q=${"x".repeat(MAX_COMPARED)}`), [A, ELSEWHERE]); // too long to look through
});

test("notices a link that a page made of what the agent wrote", () => {
  const written = ["order 58213", "see tumour clinic", `${B}/tumour`];
  for (const link of [`${B}/?q=58213`, `${B}/go/seetumourclinic/now`, `${B}/tumour`, `${B}/?q=%2574umour%20clinic%20see%20tumour%20clinic`, "https://x58213.maps.example/"]) {
    assert.equal(repeats(link, written), true, link);
  }
  for (const link of [`${B}/`, `${B}/orders?id=77777`, "https://news.example/tumour"]) assert.equal(repeats(link, written), false, link);
  assert.equal(repeats(`${B}/`, null), true); // what was written isn't known any more
  assert.equal(repeats(`${B}/${"x".repeat(MAX_COMPARED)}`, []), true); // too long to compare
  assert.equal(repeats(`${B}/`, []), false);
});

test("of an opened address, only what it says besides the site counts as written", () => {
  assert.equal(saysMore(B), "/");
  assert.equal(saysMore("https://order58213.maps.example/a%20b?c=d#e"), "order58213 /a b ?c=d #e");
});
