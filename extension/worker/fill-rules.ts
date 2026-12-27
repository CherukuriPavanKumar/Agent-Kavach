// Decides what may be typed where. The rules are in section 9 of the design.
import type { RefusalCode } from "../../shared/refusals.ts";
import { KAVACH_LABEL, VAULT_REFERENCE } from "./labels.ts";

export type FillValue =
  | { kind: "text"; text: string }
  | { kind: "label"; label: string }
  | { kind: "vault"; name: string; part: "username" | "password" }
  | { kind: "bad" };

export type FieldFacts = {
  inputType: string; // of an <input>, or "textarea", or "editable" for a text editor without either
  editable: boolean;
  visible: boolean;
  frameOrigin: string; // the site the field is on
  outerOrigins: string[]; // the sites around it, if it is in a frame
};

/** The last login Kavach typed, to recognise its form. */
export type LastFill = { documentId: string; formId: number; sites: string[] };

const TEXT_TYPES = ["text", "email", "tel", "search", "url", "textarea", "editable"];

/** Works out what the agent wants typed. A label inside other text is a mistake, and must not be typed as it is. */
export function parseValue(value: string): FillValue {
  const reference = /^\{\{vault:([a-z0-9-]+)\.(username|password)\}\}$/.exec(value);
  if (reference) return { kind: "vault", name: reference[1]!, part: reference[2] as "username" | "password" };
  const label = KAVACH_LABEL.exec(value);
  if (label && value === `[${label[1]}]` && value === value.toUpperCase()) return { kind: "label", label: label[1]! };
  if (label || VAULT_REFERENCE.test(value)) return { kind: "bad" };
  return { kind: "text", text: value };
}

export function checkVaultFill(part: "username" | "password", sites: string[], field: FieldFacts): RefusalCode | null {
  if (isInOtherSitesPage(field)) return "other_site_frame";
  if (!sites.includes(field.frameOrigin)) return "wrong_site";
  const types = part === "password" ? ["password"] : ["text", "email"];
  return types.includes(field.inputType) && field.editable && field.visible ? null : "wrong_field";
}

/** "new_site" means that everything else is fine. */
export function checkLabelFill(seenOn: string[], field: FieldFacts): RefusalCode | null {
  if (isInOtherSitesPage(field)) return "other_site_frame";
  if (!TEXT_TYPES.includes(field.inputType) || !field.editable || !field.visible) return "wrong_kind";
  return seenOn.includes(field.frameOrigin) ? null : "new_site";
}

function isInOtherSitesPage({ frameOrigin, outerOrigins }: FieldFacts): boolean {
  return outerOrigins.some((outer) => outer !== frameOrigin);
}

type LoginClick = {
  documentId: string; formId: number | null; passwordFields: number; newPassword: boolean; submitsTo: string | null;
};

/** Whether this click sends a login that Kavach has just filled, to a site that login allows. */
export function isKavachLogin(click: LoginClick, lastFill: LastFill | null): boolean {
  return (
    lastFill !== null &&
    click.documentId === lastFill.documentId &&
    click.formId === lastFill.formId &&
    click.passwordFields === 1 &&
    !click.newPassword &&
    click.submitsTo !== null &&
    lastFill.sites.includes(click.submitsTo)
  );
}
