// Decides which web addresses the agent may open.
import { LABEL, VAULT_REFERENCE } from "./labels.ts";

/** Gives the cleaned address, or null to refuse it. */
export function checkAddress(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  // Kavach never puts real values into an address, so a label in one is a mistake or a trick.
  const plain = decodePercent(url.href);
  if (LABEL.test(plain) || VAULT_REFERENCE.test(plain)) return null;
  return url.href;
}

/** Shortens an address to its site, such as https://shop.example. Gives null for one that isn't written in full. */
export function siteFrom(address: string): string | null {
  const checked = checkAddress(address);
  if (!checked) return null;
  const { origin, username, password, hostname } = new URL(checked);
  // A * would look as if it covered several sites, but match none.
  return username || password || hostname.includes("*") ? null : origin;
}

/** Turns %5B into [, and so on. Unlike decodeURIComponent, it doesn't fail on a broken address. */
function decodePercent(text: string): string {
  return text.replace(/%([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
}
