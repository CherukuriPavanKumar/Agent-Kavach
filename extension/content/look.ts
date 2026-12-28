// Sums up everything that can be seen on the page in one number. If it differs after a click, something changed.
import type { DocumentRead } from "../content-messages.ts";
import { elementOf } from "./describe.ts";
import { readDocument } from "./read.ts";
import { contentOf } from "./typed.ts";

const STATES = ["aria-checked", "aria-pressed", "aria-selected", "aria-expanded", "aria-current"];

/** Only this number leaves the page, because what is in the fields is private. */
export async function look(): Promise<number | null> {
  const page = await readDocument();
  if (!page) return null;
  const seen = [page.address, page.title, page.items, page.items.map(stateOf)];
  return numberFor(JSON.stringify(seen, (name, value) => (name === "mark" ? undefined : value))); // nobody can see a mark
}

function stateOf(item: DocumentRead["items"][number]): unknown {
  const element = "localId" in item ? elementOf(item.localId) : null;
  if (!element) return null;
  const isPassword = element.matches("input[type=password]");
  return [isPassword ? null : contentOf(element), ...STATES.map((name) => element.getAttribute(name))];
}

/** A simple hash (FNV-1a). Two different pages almost never get the same number. */
function numberFor(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}
