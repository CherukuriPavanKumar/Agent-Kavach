// The press_enter tool. Enter mostly presses the form's button, so it follows the rules for clicking that button.
import { refuse, type RefusalCode } from "../../shared/refusals.ts";
import type { EnterAnswer } from "../content-messages.ts";
import { act, siteOf } from "./click.ts";
import { findItem } from "./items.ts";
import type { Done } from "./record.ts";
import { askContent, ifGone, kavachSite } from "./tab.ts";
import type { Vault } from "./vault.ts";

export async function pressEnter(id: number, vault: Vault, signal: AbortSignal): Promise<Done> {
  const pageSite = await kavachSite();
  if (!pageSite) return { result: refuse("no_page"), site: null };
  const item = await findItem(id);
  if (!item) return { result: refuse("stale_id"), site: null };

  const site = siteOf(item, pageSite);
  const no = (code: RefusalCode): Done => ({ result: refuse(code), site });
  if (item.type !== "field") return no("wrong_kind");
  const answer = await askContent<EnterAnswer | null>(item.documentId, { do: "describe_enter", localId: item.localId })
    .catch(ifGone(null));
  if (!answer || answer.field !== item.label) return no("stale_id");
  return act("press_enter", item, answer.target, pageSite, vault, signal);
}
