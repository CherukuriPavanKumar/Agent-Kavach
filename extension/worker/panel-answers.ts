// Does what the side panel asks, and answers it. No answer ever contains a password.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import { answerQuestion, dropQuestion, openQuestion } from "./approvals.ts";
import { exportVault, importVault } from "./backup.ts";
import type { Border } from "./border.ts";
import { endTurn, placesNow } from "./hand-over.ts";
import type { Handoff } from "./handoff.ts";
import type { startLink } from "./link.ts";
import { maskForReceipt } from "./outgoing.ts";
import type { PassLog } from "./pass-log.ts";
import type { PassKeeper } from "./pass.ts";
import { buildReceipt, sitesIn } from "./receipt.ts";
import type { ActivityRecord } from "./record.ts";
import type { AgentSession } from "./session.ts";
import { heldTabs, releaseTab } from "./tabs.ts";
import type { Vault } from "./vault.ts";

const importProblems = {
  bad_file: "This isn't a Kavach backup, or it is damaged. Nothing was changed.",
  wrong_passphrase: "That passphrase isn't right for this backup. Nothing was changed.",
};

export function createPanelAnswers(
  vault: Vault, link: ReturnType<typeof startLink>, record: ActivityRecord, pass: PassKeeper, passLog: PassLog, border: Border, handoff: Handoff, agent: AgentSession,
) {
  /** Made anew each time, because an action may still have been under way when the pass ended. */
  async function receiptNow() {
    const ended = await pass.lastEnded();
    if (!ended || (await vault.state()) !== "unlocked") return undefined;
    const log = await passLog.of(ended.id);
    if (log.length === 0) return undefined; // a lock has just cleared it, and an empty receipt would say that nothing happened
    const { goal, sites } = await maskForReceipt(ended.goal, sitesIn(ended, log), vault);
    return buildReceipt(ended, log, goal, (site) => sites.get(site)!);
  }

  /** Your turn, if it is, and the sites you are on now. */
  async function turnNow() {
    const turn = await handoff.current();
    if (!turn || (await vault.state()) !== "unlocked") return undefined;
    return { id: turn.id, reason: turn.reason, places: await placesNow(vault) };
  }

  async function perform(request: PanelRequest): Promise<Partial<PanelAnswer>> {
    switch (request.do) {
      case "opened":
        await link.connect();
        await link.look();
        return {};
      case "status":
        await link.look(); // only while the panel is open, which asks this every second
        if (!(await agent.hasMet())) await link.connect(); // a new user is about to start the first agent, and shouldn't wait for the alarm
        return {};
      case "pair_again":
        link.pairAgain();
        return {};
      case "answer_pairing":
        link.answerPairing(request.id, request.yes, request.typed);
        return {};
      case "create_vault":
        await vault.create(request.passphrase);
        return {};
      case "unlock":
        return (await vault.unlock(request.passphrase)) ? {} : { problem: "That passphrase isn't right." };
      case "lock":
        await vault.lock();
        dropQuestion();
        return {};
      case "delete_vault":
        await vault.destroy();
        dropQuestion();
        return {};
      case "export_vault":
        return { backup: await exportVault(vault) };
      case "import_vault": {
        const result = await importVault(request.file, request.passphrase, vault, request.replace);
        if (result !== "ok") return { problem: importProblems[result] };
        dropQuestion();
        return {};
      }
      case "answer": {
        const problem = answerQuestion(request);
        return problem ? { problem } : {};
      }
      case "stop_pass":
        await pass.stop();
        return {};
      case "continue_without_pass":
        await pass.continueWithout();
        return {};
      case "close_receipt":
        await pass.forgetEnded();
        return {};
      case "end_turn":
        await endTurn(request.isDone, { handoff, vault, border });
        return {};
      case "allow_turns":
        await handoff.allowAgain();
        return {};
      case "release_tab":
        await releaseTab(request.id, request.forAgent);
        return {};
      case "entries":
        return { entries: { logins: await vault.logins(), details: await vault.details() } };
      case "record":
        return { record: await record.entries() };
      case "username":
        return { username: (await vault.openLogin(request.id)).username };
      case "save_login":
        await vault.saveLogin(request.login);
        return {};
      case "delete_login":
        await vault.deleteLogin(request.id);
        return {};
      case "save_detail":
        await vault.saveDetail(request.detail);
        return {};
      case "delete_detail":
        await vault.deleteDetail(request.label);
        return {};
    }
  }

  return async function answer(request: PanelRequest): Promise<PanelAnswer> {
    const result = await perform(request).catch((error: Error) => ({
      problem: error.message || "Something went wrong inside Kavach.",
    }));
    const held = (await heldTabs()).map(({ id, tab }) => ({ id, site: tab.url ? new URL(tab.url).origin : null }));
    const now = { status: link.status(), pairing: link.pairing(), declined: link.isDeclined(), isNew: !(await agent.hasMet()), vault: await vault.state(), question: openQuestion() };
    const currentPass = (await pass.current()) ?? undefined; // first, because it ends one whose time is up
    const receipt = await receiptNow().catch(() => undefined); // one that can't be made mustn't take "Stop now" with it
    const stopped = await pass.isStopped();
    return { ...now, pass: currentPass, receipt, stopped, held, turn: await turnNow(), turnRefused: await handoff.isRefused(), ...result };
  };
}
