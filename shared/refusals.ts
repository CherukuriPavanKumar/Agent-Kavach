// Every reason Kavach can refuse a request, with the exact words the agent receives.
// The text is fixed so that it can never carry anything from a web page. Only "stillOn" isn't: see below.

const NOT_LOADED = "The page could not be loaded: ";
const RETRY =
  " Try once more at most, then tell the user. After a click or Enter, what was sent may have arrived, so ask them before you do it again.";

export const refusalTexts = {
  // Connection
  not_paired: `Kavach isn't paired with Chrome yet. Ask the user to run Kavach's setup command in their own terminal.`,
  not_connected: "Kavach's Chrome extension isn't connected. Ask the user to check that Chrome is open.",
  busy: "Another agent session is using Kavach, or its port is in use. Ask the user to close it.",
  interrupted: "The connection stopped partway. The action may have happened. Use read_page to check.",
  cancelled: "The request was cancelled.",
  stopped_midway:
    "This was stopped partway, because the pass ended or the vault was locked. It may have happened already. " +
    "Don't do it again before the user has checked.",
  internal: "Something went wrong inside Kavach.",

  // Vault
  locked: "The vault is locked. Ask the user to open Kavach's side panel and unlock it.",
  unknown_secret: "There is no such label or vault entry.",
  not_kept: "The user typed that themselves, and Kavach keeps no copy, so it can't be typed for you. If it's needed again, call hand_over.",
  unknown_label: "Kavach doesn't know that label. It may be from an earlier session.",

  // Pages and items
  bad_address: "Kavach only opens http and https addresses, with no labels or vault references in them.",
  no_page: "There is no page that can be read in the Kavach tab: none was opened, or it is a file such as a PDF. Use open_page with another address.",
  site_unreachable: `${NOT_LOADED}the site can't be reached. It may be down.${RETRY}`,
  address_not_found: `${NOT_LOADED}there is no site with this address. Check how it is spelled.${RETRY}`,
  unsafe_site: `${NOT_LOADED}Chrome can't make a safe connection, for example because the site's certificate isn't trusted. Don't look for a way around it.${RETRY}`,
  too_slow: `${NOT_LOADED}the site took too long to answer.${RETRY}`,
  cut_off: `The page didn't finish loading: the connection stopped halfway, so it can't be read.${RETRY}`,
  nothing_opened:
    "No page opened: the site sent a download or an empty answer. Chrome doesn't tell Kavach which. Kavach doesn't support downloads, so don't try again. " +
    "Tell the user, because a file may have been saved. After a click or Enter, what was sent may have arrived. " +
    "You are still on the page in stillOn. If that isn't there, use open_page with another address.",
  no_such_tab: "There is no such Kavach tab. Use read_page to see the open ones.",
  stale_id: "That item is no longer on the page as you saw it. Use read_page again.",
  wrong_kind: "That item can't be used that way.",
  not_answering: "The page isn't answering. It may be showing a message box. Ask the user to look at the Kavach tab.",

  invalid_form:
    "The browser didn't send this form, because a field in it is missing or not filled in correctly. \"fields\" says which, and what each must be. " +
    "If one was typed from a saved login or detail, tell the user to check what they saved. Don't make up a value.",

  // Filling
  bad_value: "Nothing was typed. Write a label with its brackets, such as [MY_EMAIL]. A label or vault reference must be the whole value.",
  wrong_site:
    "This login isn't allowed on this site. Don't try another way. The user can add the site in the vault.",
  wrong_field: "This login can't go into that kind of field.",
  other_site_frame: "Kavach doesn't fill personal values in a frame from another site, or on a page without a site of its own.",
  new_site: "That value hasn't been approved for this site.",

  // Passes
  bad_pass: "A pass needs a goal in words, and full site addresses, such as https://shop.example.",
  pass_waiting: "The user is still looking at your pass request. Call request_pass again to wait for the answer.",
  pass_ended:
    "The pass has ended, so nothing is allowed until the user decides. Tell them that they can press \"Continue without a pass\" " +
    "in Kavach's side panel. Use request_pass only if what is left needs several steps that Kavach would ask about.",

  // The user's turn
  user_turn: "It's the user's turn in the Kavach tab. Call hand_over again to wait until they are done.",
  turn_refused:
    "The user refused to take over, so you can't ask for it again. Tell them what is missing. " +
    "If they change their mind, they can press \"Let the agent ask again\" in Kavach's side panel.",

  // Asking the user
  declined: "The user said no. Don't try another way.",
  no_answer: "The user didn't answer in time. Ask them before trying again.",
} as const;

/** What a field that the browser won't send must be, with invalid_form. Fixed too: nothing from the page, and never the value. */
export const expectedTexts = {
  missing: "It must be filled in, ticked or chosen.",
  email: "It must be an email address, such as name@example.com.",
  address: "It must be a full web address, starting with https://.",
  number: "It must be a number.",
  date: "It must be a complete date or time.",
  format: "The page wants it written in another way. Look for a hint on the page.",
  too_short: "It must be longer.",
  too_long: "It must be shorter.",
  too_low: "It must be higher or later.",
  too_high: "It must be lower or earlier.",
  step: "The page allows only certain numbers or times here, such as whole numbers.",
  other: "The page doesn't accept it. Look for a reason on the page.",
} as const;
export type Expected = keyof typeof expectedTexts;

export type RefusalCode = keyof typeof refusalTexts;
export type Refusal = {
  ok: false;
  code: RefusalCode;
  message: string;
  fields?: { id?: number; expects: (typeof expectedTexts)[Expected] }[]; // only with invalid_form: one of the texts above for each. No ID for a field that wasn't read.
  stillOn?: string; // only with nothing_opened: the address of the page that is still open, masked like any other address
};

export function refuse(code: RefusalCode): Refusal {
  return { ok: false, code, message: refusalTexts[code] };
}
