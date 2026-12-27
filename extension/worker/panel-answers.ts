// Does what the side panel asks, and answers it. No answer ever contains a password.
import type { Entries, PanelAnswer, PanelRequest } from "../panel-messages.ts";
import type { startLink } from "./link.ts";
import type { Vault } from "./vault.ts";

export function createPanelAnswers(vault: Vault, link: ReturnType<typeof startLink>) {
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
        return {};
      case "entries":
        return { entries: await entries() };
      case "username":
        return { username: (await vault.openLogin(request.id)).username };
      case "save_login":
        await vault.saveLogin(request.login);
        return { entries: await entries() };
      case "delete_login":
        await vault.deleteLogin(request.id);
        return { entries: await entries() };
      case "save_details":
        await vault.saveDetails(request.details);
        return { entries: await entries() };
    }
  }

  async function entries(): Promise<Entries> {
    return { logins: await vault.logins(), details: await vault.details() };
  }

  return async function answer(request: PanelRequest): Promise<PanelAnswer> {
    const result = await perform(request).catch((error: Error) => ({
      problem: error.message || "Something went wrong inside Kavach.",
    }));
    return { status: link.status(), vault: await vault.state(), ...result };
  };
}
