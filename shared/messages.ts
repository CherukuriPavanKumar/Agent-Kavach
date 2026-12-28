// Every message that crosses between the agent, the server and the extension.
// Each schema checks real data when it arrives. The matching type is made from the schema,
// so the two can't disagree. "strictObject" refuses any property that isn't listed.

import * as z from "zod";
import { MAX_PASS_MINUTES } from "./config.ts";
import { expectedTexts, refusalTexts, type RefusalCode } from "./refusals.ts";

// zod normally builds faster checks with "new Function", which Chrome forbids in extensions.
z.config({ jitless: true });

// ---- What the agent can ask for ----

const itemId = z.int().positive();
const minutes = z.int().min(1).max(MAX_PASS_MINUTES);
const name = z.string().max(60); // of a login, or a detail's label
const site = z.string().max(2000);
const flow = z.strictObject({ from: site, to: site }); // text from one site may go to another
export type Flow = z.infer<typeof flow>;

/** What each tool takes. The server shows these to the agent. */
export const toolInputs = {
  open_page: z.strictObject({ address: z.string() }),
  read_page: z.strictObject({ section: itemId.optional(), part: z.int().positive().optional() }),
  click: z.strictObject({ id: itemId }),
  press_enter: z.strictObject({ id: itemId }),
  switch_tab: z.strictObject({ id: z.int().positive() }),
  fill: z.strictObject({
    fields: z
      .array(z.strictObject({ id: itemId, value: z.union([z.string(), z.boolean()]) }))
      .min(1)
      .max(30),
  }),
  request_pass: z.strictObject({
    goal: z.string().min(1).max(300),
    sites: z.array(site).min(1).max(10),
    logins: z.array(name).max(10).optional(),
    details: z.array(name).max(20).optional(),
    flows: z.array(flow).max(20).optional(),
    forms: z.boolean().optional(),
    messages: z.boolean().optional(),
    minutes: minutes.optional(),
  }),
  hand_over: z.strictObject({ reason: z.string().min(1).max(200) }),
};

export const toolRequestSchema = z.discriminatedUnion("tool", [
  toolInputs.open_page.extend({ tool: z.literal("open_page") }),
  toolInputs.read_page.extend({ tool: z.literal("read_page") }),
  toolInputs.click.extend({ tool: z.literal("click") }),
  toolInputs.fill.extend({ tool: z.literal("fill") }),
  toolInputs.press_enter.extend({ tool: z.literal("press_enter") }),
  toolInputs.switch_tab.extend({ tool: z.literal("switch_tab") }),
  toolInputs.request_pass.extend({ tool: z.literal("request_pass") }),
  toolInputs.hand_over.extend({ tool: z.literal("hand_over") }),
]);
export type ToolRequest = z.infer<typeof toolRequestSchema>;

// ---- What a page looks like to the agent ----

// Set only for items inside a frame from another site. Holds that site's address.
const frame = z.string().optional();

export const pageItemSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), text: z.string(), frame }),
  z.strictObject({ type: z.literal("image"), text: z.string(), frame }),
  z.strictObject({
    type: z.enum(["link", "button"]),
    id: itemId,
    label: z.string(),
    disabled: z.literal(true).optional(),
    frame,
  }),
  // A field says whether it is filled, never what it contains.
  z.strictObject({
    type: z.literal("field"),
    id: itemId,
    label: z.string(),
    state: z.enum(["empty", "filled"]),
    matchesTyped: z.boolean().optional(),
    frame,
  }),
  // Also used for radio buttons.
  z.strictObject({ type: z.literal("checkbox"), id: itemId, label: z.string(), checked: z.boolean(), frame }),
  z.strictObject({
    type: z.literal("choice"),
    id: itemId,
    label: z.string(),
    selected: z.string(),
    options: z.array(z.string()),
    frame,
  }),
]);
export type PageItem = z.infer<typeof pageItemSchema>;

const count = z.int().positive().optional(); // not there if there are none

/** One line of an outline: a section, or one part of a page without useful headings. */
const outlineEntrySchema = z.strictObject({
  id: itemId.optional(), // opens this section
  part: z.int().positive().optional(), // opens this part
  heading: z.string(), // or the first words, if it doesn't start with a heading
  level: z.int().optional(), // of the heading, 1 for the biggest
  characters: z.int(),
  links: count,
  buttons: count,
  fields: count,
  forms: count,
  frame,
});
export type OutlineEntry = z.infer<typeof outlineEntrySchema>;

export const pageSchema = z.strictObject({
  address: z.string(),
  title: z.string(),
  note: z.string(),
  vault: z.array(z.string()), // names of logins allowed on this site
  part: z.int().positive(),
  parts: z.int().positive(),
  // Only there if the agent has more than one tab. One on a site outside the pass is listed without its address.
  tabs: z
    .array(z.strictObject({ id: z.int(), address: z.string(), outsidePass: z.literal(true).optional(), current: z.boolean() }))
    .optional(),
  outline: z.array(outlineEntrySchema).optional(), // of a long page. Then there are no items.
  items: z.array(pageItemSchema),
});
export type Page = z.infer<typeof pageSchema>;

// ---- What the agent gets back ----

/** What you approve for a pass. The agent gets it back, so that it knows its limits. */
const passTermsSchema = z.strictObject({
  sites: z.array(z.string()), // each one in full, such as https://shop.example
  logins: z.array(z.string()), // names
  details: z.array(z.string()), // labels, such as MY_NAME
  flows: z.array(flow), // between these sites, text may move without asking
  forms: z.boolean(), // send forms without asking
  messages: z.boolean(), // send messages without asking
  minutes,
});
export type PassTerms = z.infer<typeof passTermsSchema>;

// Only there if Kavach asked the user, who said yes. So the agent doesn't have to guess.
const approved = z.literal(true).optional();

// Only there if a click opened a tab. The agent is in it now, and can go back to the one it came from.
const newTab = z.strictObject({ id: z.int(), from: z.int() }).optional();

const successSchema = z.discriminatedUnion("tool", [
  z.strictObject({ ok: z.literal(true), tool: z.enum(["open_page", "switch_tab"]), address: z.string() }),
  z.strictObject({ ok: z.literal(true), tool: z.literal("read_page"), page: pageSchema }),
  z.strictObject({ ok: z.literal(true), tool: z.enum(["click", "press_enter"]), changed: z.boolean(), approved, newTab }),
  z.strictObject({ ok: z.literal(true), tool: z.literal("fill"), filled: z.int().positive(), approved }),
  z.strictObject({ ok: z.literal(true), tool: z.literal("hand_over"), status: z.enum(["done", "waiting"]) }),
  z.discriminatedUnion("status", [
    z.strictObject({ ok: z.literal(true), tool: z.literal("request_pass"), status: z.literal("waiting") }),
    z.strictObject({ ok: z.literal(true), tool: z.literal("request_pass"), status: z.literal("approved"), pass: passTermsSchema }),
  ]),
]);

const refusalSchema = z.strictObject({
  ok: z.literal(false),
  code: z.enum(Object.keys(refusalTexts) as RefusalCode[]),
  message: z.string(),
  stillOn: z.string().optional(),
  fields: z.array(z.strictObject({ id: itemId.optional(), expects: z.enum(Object.values(expectedTexts)) })).optional(),
});

export const toolResultSchema = z.discriminatedUnion("ok", [successSchema, refusalSchema]);
export type ToolResult = z.infer<typeof toolResultSchema>;

// ---- What the server and the extension say to each other ----

const requestId = z.string();

export const linkMessageSchema = z.discriminatedUnion("t", [
  // Proving who they are, in this order. See handshake.ts.
  z.strictObject({ t: z.literal("hello"), nonce: z.string() }), // from the server
  z.strictObject({ t: z.literal("proof"), nonce: z.string(), proof: z.string() }), // from the extension
  z.strictObject({ t: z.literal("welcome"), proof: z.string(), sessionId: z.string() }), // from the server

  // Pairing, in this order. See pairing.ts.
  z.strictObject({ t: z.literal("pair_offer"), fingerprint: z.string(), sealed: z.string() }), // from the server
  z.strictObject({ t: z.literal("pair_answer"), half: z.string() }), // from the extension, after the user pressed Connect
  z.strictObject({ t: z.literal("pair_reveal"), half: z.string() }), // from the server, which now shows the number
  z.strictObject({ t: z.literal("pair_typed"), sealed: z.string() }), // from the extension, after the user typed the number
  z.strictObject({ t: z.literal("pair_open"), digits: z.int().min(0).max(999_999), nonce: z.string() }), // from the server
  z.strictObject({ t: z.literal("pair_accept"), nonce: z.string(), proof: z.string() }), // from the extension, if the digits fit
  z.strictObject({ t: z.literal("pair_done"), proof: z.string() }), // from the server, which has saved the key

  // Working together
  z.strictObject({ t: z.literal("request"), requestId, request: toolRequestSchema }),
  z.strictObject({ t: z.literal("result"), requestId, result: toolResultSchema }),
  z.strictObject({ t: z.literal("cancel"), requestId }),
  z.strictObject({ t: z.literal("keepalive") }),
]);
export type LinkMessage = z.infer<typeof linkMessageSchema>;

/** Reads a message that has just arrived. Gives null if it isn't exactly one of the messages above. */
export function parseLinkMessage(text: string): LinkMessage | null {
  try {
    return linkMessageSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}
