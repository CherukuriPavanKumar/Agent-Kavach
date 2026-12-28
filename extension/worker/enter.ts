// The press_enter tool. Enter mostly presses the form's button, so it follows the rules for clicking that button.
import { refuse, type RefusalCode } from "../../shared/refusals.ts";
import type { EnterAnswer } from "../content-messages.ts";
import { act } from "./click.ts";
import { findItem, isStillCalled, siteOf } from "./items.ts";
import type { Done } from "./record.ts";
import { askContent, ifGone, kavachSite } from "./tab.ts";
import { allow, type Turn } from "./turn.ts";

export async function pressEnter(id: number, turn: Turn): Promise<Done> {
  const pageSite = await kavachSite();
  if (!pageSite) return { result: refuse("no_page"), site: null };
  const item = await findItem(id);
  if (!item) return { result: refuse("stale_id"), site: null };

  const site = siteOf(item, pageSite);
  const no = (code: RefusalCode): Done => ({ result: refuse(code), site });
  if (item.type !== "field") return no("wrong_kind");
  const problem = await allow({ sites: [pageSite, site] }, turn);
  if (problem) return no(problem);
  const answer = await askContent<EnterAnswer | null>(item.documentId, { do: "describe_enter", localId: item.localId })
    .catch(ifGone(null));
  if (!answer || !(await isStillCalled(item, answer.field))) return no("stale_id");
  return act("press_enter", item, answer.target, pageSite, turn);
}
