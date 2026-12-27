// Decides which web addresses the agent may open.

const LABEL = /\[[A-Z][A-Z0-9_]*\]/; // such as [MY_EMAIL] or [EMAIL_1]
const VAULT_REFERENCE = /\{\{\s*vault:/i; // such as {{vault:shop.password}}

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

/** Turns %5B into [, and so on. Unlike decodeURIComponent, it doesn't fail on a broken address. */
function decodePercent(text: string): string {
  return text.replace(/%([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
}
