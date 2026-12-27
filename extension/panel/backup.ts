// The panel's backup part: saves the encrypted vault as a file, and restores one.
import { MAX_BACKUP_SIZE } from "../../shared/config.ts";
import type { PanelRequest } from "../panel-messages.ts";
import type { VaultState } from "../worker/vault.ts";
import { ask, onSubmit, timeToRead } from "./ask.ts";

const REPLACE = "Really replace your vault?";

const saveButton = document.querySelector<HTMLButtonElement>("#save-backup")!;
const done = document.querySelector<HTMLElement>("#backup-done")!;
const form = document.querySelector<HTMLFormElement>("#restore")!;
const restoreButton = form.querySelector("button")!;

let hasVault = false;

/** Call this when the panel shows another screen. */
export function clearBackup(state: VaultState): void {
  hasVault = state !== "none";
  saveButton.hidden = state !== "unlocked";
  done.textContent = "";
  form.reset();
}

saveButton.addEventListener("click", async () => {
  try {
    const { backup } = await ask({ do: "export_vault" });
    download(backup!, `kavach-backup-${today()}.json`);
    done.textContent = "Check that the file is in your downloads. Keep it and your passphrase safe, but not in the same place.";
  } catch (error) {
    done.textContent = (error as Error).message;
  }
});

export function onRestore(send: (request: PanelRequest) => Promise<void>): void {
  onSubmit(form, async (fields) => {
    const replace = restoreButton.textContent === REPLACE;
    if (hasVault && !replace) {
      restoreButton.textContent = REPLACE;
      return timeToRead(); // the button is off until this ends
    }
    restoreButton.textContent = "Restore";
    const file = fields.get("file") as File;
    if (file.size > MAX_BACKUP_SIZE) throw new Error("This file is too big to be a Kavach backup.");
    const passphrase = String(fields.get("passphrase"));
    await send({ do: "import_vault", file: await file.text(), passphrase, replace });
    form.reset();
    form.closest("details")!.open = false;
    done.textContent = "Restored. Unlock it with the backup's passphrase.";
  });
}

// A yes was for this file, so another file or passphrase needs another yes.
form.addEventListener("input", () => (restoreButton.textContent = "Restore"));
form.addEventListener("reset", () => (restoreButton.textContent = "Restore"));

function download(text: string, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000); // the download needs it for a moment
}

/** Such as 2026-12-31, in your own time zone. */
function today(): string {
  const now = new Date();
  const two = (number: number) => String(number).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
