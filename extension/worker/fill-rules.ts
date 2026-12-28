// Decides what may be typed where. The rules are in section 9 of the design.
import type { RefusalCode } from "../../shared/refusals.ts";
import type { Danger } from "./danger.ts";
import { BARE_LABEL, KAVACH_LABEL, VAULT_REFERENCE } from "./labels.ts";

/** What of a login can be typed. */
export type LoginPart = "username" | "password" | "code";

export type FillValue =
  | { kind: "text"; text: string }
  | { kind: "label"; label: string }
  | { kind: "vault"; name: string; part: LoginPart }
  | { kind: "bad" };

export type FieldFacts = {
  inputType: string; // of an <input>, or "textarea", or "editable" for a text editor without either
  editable: boolean;
  visible: boolean;
  frameOrigin: string; // the site the field is on
  outerOrigins: string[]; // the sites around it, if it is in a frame
  codeRoom: number; // how many digits of a one-time code fit in it. 0 if it isn't clearly for one.
};

/** The last login Kavach typed, to recognise its form. The fields are the ones that still hold what Kavach typed. */
export type LastFill = {
  documentId: string; formId: number; loginId: string; sites: string[]; fields: number[]; parts: LoginPart[];
};

const TEXT_TYPES = ["text", "email", "tel", "search", "url", "textarea", "editable"];

/** Works out what the agent wants typed. A label inside other text, or without brackets, is a mistake: it isn't typed. */
export function parseValue(value: string): FillValue {
  const reference = /^\{\{vault:([a-z0-9-]+)\.(username|password|code)\}\}$/.exec(value);
  if (reference) return { kind: "vault", name: reference[1]!, part: reference[2] as LoginPart };
  const label = KAVACH_LABEL.exec(value);
  if (label && value === `[${label[1]}]` && value === value.toUpperCase()) return { kind: "label", label: label[1]! };
  if (label || BARE_LABEL.test(value) || VAULT_REFERENCE.test(value) || /^\s*\{?vault:/i.test(value)) return { kind: "bad" };
  return { kind: "text", text: value };
}

/** "codeDigits" is how long the login's one-time codes are. */
export function checkVaultFill(part: LoginPart, sites: string[], field: FieldFacts, codeDigits = 0): RefusalCode | null {
  if (hasUnclearSite(field)) return "other_site_frame";
  if (!sites.includes(field.frameOrigin)) return "wrong_site";
  const types = part === "password" ? ["password"] : ["text", "email"];
  const fits = part === "code" ? field.codeRoom >= Math.max(codeDigits, 1) : types.includes(field.inputType);
  return fits && field.editable && field.visible ? null : "wrong_field";
}

/** "new_site" means that everything else is fine. */
export function checkLabelFill(seenOn: string[], field: FieldFacts): RefusalCode | null {
  if (hasUnclearSite(field)) return "other_site_frame";
  if (!TEXT_TYPES.includes(field.inputType) || !field.editable || !field.visible) return "wrong_kind";
  return seenOn.includes(field.frameOrigin) ? null : "new_site";
}

/** In a frame inside another site's page, or sandboxed. All sandboxed pages of all sites are called "null". */
function hasUnclearSite({ frameOrigin, outerOrigins }: FieldFacts): boolean {
  return frameOrigin === "null" || outerOrigins.some((outer) => outer !== frameOrigin);
}

type LoginClick = {
  documentId: string; formId: number | null; passwordFields: number; newPassword: boolean; submitsTo: string | null;
  choices: number[]; // the fields a person could fill in
  label: string;
  around: Danger[];
};

/** All that a button may say on the first page of a login, where only the username is asked for. */
const GOES_ON = /^(next|continue|log ?in|sign ?in|submit)$/i;

/** Whether this click sends a login that Kavach has just filled, to a site that login allows. */
export function isKavachLogin(click: LoginClick, lastFill: LastFill | null): boolean {
  return (
    lastFill !== null &&
    click.documentId === lastFill.documentId &&
    click.formId === lastFill.formId &&
    (isWholeLogin(click) || isUsernamePage(click, lastFill)) &&
    // Anything else in the form means it does more, such as setting a new email address.
    click.choices.every((field) => lastFill.fields.includes(field)) &&
    click.submitsTo !== null &&
    lastFill.sites.includes(click.submitsTo)
  );
}

function isWholeLogin(click: LoginClick): boolean {
  return click.passwordFields === 1 && !click.newPassword;
}

/** The first page of a login on two pages. Many other forms ask for an email too, so this is much stricter. */
function isUsernamePage(click: LoginClick, lastFill: LastFill): boolean {
  return (
    click.passwordFields === 0 &&
    click.choices.length === 1 &&
    lastFill.parts.every((part) => part === "username") &&
    GOES_ON.test(click.label.trim()) &&
    click.around.length === 0
  );
}
