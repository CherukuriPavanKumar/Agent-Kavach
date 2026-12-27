// Finds signs that a click pays, deletes or changes something about security. The lists are in section 5 of the design.
// It can't find every one: a page can call its delete button "Continue" and say nothing else.
import { EDGE } from "../content-messages.ts";

export type Danger = "paying" | "deleting" | "security";

const CHANGES_ACCOUNT =
  "(?:change|update|new|reset)[^.!?·]{1,25}?(?:password|passcode|e-?mail|phone number|mobile number|security)";

const onButton: Record<Danger, RegExp> = {
  paying: wholeWords("pay|payments?|buy|purchase|order|donate|subscribe|transfer"),
  deleting: wholeWords("delete|remove|deactivate|erase|close (?:\\p{L}+ )?account"),
  security: wholeWords(CHANGES_ACCOUNT),
};

// "Order", "buy" and "subscribe" are missing here, because they are in the texts of most shops and news sites.
const around: Record<Danger, RegExp> = {
  paying: wholeWords("pay|paying|payments?|transfer|card number|cvv|cvc"),
  deleting: wholeWords(
    "delet(?:e|ing|ion)|remov(?:e|ing|al)|deactivat(?:e|ing|ion)|eras(?:e|ing)|" +
      "clos(?:e|ing) (?:\\p{L}+ )?account|account closure|can['’]?t be undone|cannot be undone|permanently",
  ),
  security: wholeWords(`${CHANGES_ACCOUNT}|two-factor|2fa|passkeys?|recovery`),
};

/** For everything written on a button or link. */
export function dangersOnButton(text: string): Danger[] {
  return find(onButton, text);
}

/** For the page's title, headings, and the text near a button. */
export function dangersAround(text: string): Danger[] {
  return find(around, text);
}

/** For the place a form is sent to. Its host doesn't count, because that is only a name. */
export function dangersInAddress(address: string): Danger[] {
  if (!URL.canParse(address)) return [];
  const { pathname, search } = new URL(address);
  const plain = `${pathname}${search}`.replace(/%([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
  // changePassword and change_password are both "change Password".
  return dangersAround(plain.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " "));
}

function find(lists: Record<Danger, RegExp>, text: string): Danger[] {
  const all = readings(text);
  return (Object.keys(lists) as Danger[]).filter((danger) => all.some((one) => lists[danger].test(one)));
}

/** So "Postcode" doesn't count as "post". */
function wholeWords(words: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, "iu");
}

/** A text without look-alike letters and invisible characters. Where two elements touch, it is read both ways. */
export function readings(text: string): string[] {
  const plain = text.normalize("NFKC");
  return [plain, plain.replaceAll(EDGE, " ")].map((one) => one.replace(/\p{Cf}/gu, ""));
}
