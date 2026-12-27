// Does what the side panel asks, and answers it. No answer ever contains a password.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import { answerQuestion, dropQuestion, openQuestion } from "./approvals.ts";
import { exportVault, importVault } from "./backup.ts";
import type { startLink } from "./link.ts";
import type { ActivityRecord } from "./record.ts";
import type { Vault } from "./vault.ts";

const importProblems = {
  bad_file: "This isn't a Kavach backup, or it is damaged. Nothing was changed.",
  wrong_passphrase: "That passphrase isn't right for this backup. Nothing was changed.",
};

export function createPanelAnswers(vault: Vault, link: ReturnType<typeof startLink>, record: ActivityRecord) {
  async function perform(request: PanelRequest): Promise<Partial<PanelAnswer>> {
    switch (request.do) {
      case "opened":
        await link.connect();
        return {};
      case "status":
        return {};
      case "pair":
        return { code: await link.pair() };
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
        // It could have been made in another window, after this one asked.
        if (!request.replace && (await vault.state()) !== "none") return { problem: "There is already a vault." };
        const result = await importVault(request.file, request.passphrase, vault);
        if (result !== "ok") return { problem: importProblems[result] };
        dropQuestion();
        return {};
      }
      case "answer":
        answerQuestion(request.id, request.yes);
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
    return { status: link.status(), vault: await vault.state(), question: openQuestion(), ...result };
  };
}
