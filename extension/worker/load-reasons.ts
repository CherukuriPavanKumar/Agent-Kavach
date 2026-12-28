// Turns Chrome's many reasons why a page can't be loaded into a few simple ones.
import type { RefusalCode } from "../../shared/refusals.ts";

export type LoadProblem = Extract<RefusalCode, "site_unreachable" | "address_not_found" | "unsafe_site" | "too_slow" | "cut_off" | "nothing_opened">;

/** Null if the load was only called off, as for a download, or because another page was opened meanwhile. */
export function reasonFor(error: string): LoadProblem | null {
  const name = error.replace("net::ERR_", "");
  if (name === "ABORTED") return null;
  if (/^NAME_/.test(name)) return "address_not_found";
  if (/^(?:CERT|SSL)/.test(name)) return "unsafe_site";
  if (/TIMED_OUT$/.test(name)) return "too_slow";
  return "site_unreachable";
}
