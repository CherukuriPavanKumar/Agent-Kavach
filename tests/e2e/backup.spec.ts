import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { startKavach } from "./harness.ts";
import { openTab } from "./shared.ts";

const PASSPHRASE = "maple-tiger-ocean-violin-desk"; // the harness creates vaults with it

let kavach: Awaited<ReturnType<typeof startKavach>>;
test.beforeAll(async () => {
  kavach = await startKavach();
  await kavach.pair();
});
test.beforeEach(async () => {
  await kavach.startOver();
  await kavach.unlock();
  await kavach.ask({
    do: "save_login",
    login: { name: "shop", sites: ["https://shop.example"], username: "priya.s", password: "S3cret!pass" },
  });
});
test.afterAll(async () => kavach.close());

async function saveBackup(panel: Page) {
  await openTab(panel, "Settings");
  const download = panel.waitForEvent("download");
  await panel.getByRole("button", { name: "Save a backup" }).click();
  const file = await download;
  return { name: file.suggestedFilename(), path: await file.path() };
}

async function fillRestore(panel: Page, file: string | { name: string; mimeType: string; buffer: Buffer }, passphrase: string) {
  if (!(await panel.locator("#view-settings").isVisible())) await openTab(panel, "Settings");
  const form = panel.getByRole("form", { name: "Restore a backup" });
  if (!(await form.isVisible())) await panel.getByText("Restore a backup").first().click();
  await form.getByLabel("Backup file").setInputFiles(file);
  await form.getByLabel("The backup's passphrase").fill(passphrase);
  return form;
}

test("export, delete the vault, and import again", async () => {
  const panel = await kavach.openPanel();
  const backup = await saveBackup(panel);
  expect(backup.name).toMatch(/^kavach-backup-\d{4}-\d\d-\d\d\.json$/);
  const text = await readFile(backup.path, "utf8");
  for (const secret of ["shop", "priya", "S3cret"]) expect(text).not.toContain(secret);

  await kavach.ask({ do: "delete_vault" });
  await expect(panel.getByRole("button", { name: "Create my vault" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Save a backup" })).toBeHidden();
  const form = await fillRestore(panel, backup.path, PASSPHRASE);
  await form.getByRole("button", { name: "Restore" }).click(); // there is no vault to lose, so no question
  await expect(panel.locator("#unlock")).toBeVisible();
  await expect(panel.locator("#unlock").getByText("Restored. Unlock it")).toBeVisible();
  await expect(panel.locator("#restore input[name=passphrase]")).toHaveValue(""); // folded away now

  await panel.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await panel.getByRole("button", { name: "Unlock" }).click();
  await expect(panel.locator("#logins")).toContainText("shop");
  const { entries } = await kavach.ask({ do: "entries" });
  expect((await kavach.ask({ do: "username", id: entries!.logins[0]!.id })).username).toBe("priya.s");
});

test("asks before it replaces a vault, and a failed import changes nothing", async () => {
  const panel = await kavach.openPanel();
  const backup = await saveBackup(panel);
  await kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: ["Priya Sharma"] } }); // newer than the backup
  await expect(panel.locator("#details")).toContainText("[MY_NAME]");

  const form = await fillRestore(panel, backup.path, "maple-tiger-ocean-violin-dusk");
  await form.getByRole("button", { name: "Restore" }).click();
  const really = form.getByRole("button", { name: "Really replace your vault?" });
  await really.click();
  await expect(form.getByRole("alert")).toContainText("passphrase isn't right");
  await fillRestore(panel, { name: "notes.json", mimeType: "application/json", buffer: Buffer.from("{}") }, PASSPHRASE);
  await form.getByRole("button", { name: "Restore" }).click();
  await really.click();
  await expect(form.getByRole("alert")).toContainText("isn't a Kavach backup");
  await expect(panel.locator("#details")).toContainText("[MY_NAME]");

  await fillRestore(panel, backup.path, PASSPHRASE);
  await form.getByRole("button", { name: "Restore" }).click();
  await expect(panel.locator("#details")).toContainText("[MY_NAME]"); // one press only asks
  await really.click();
  await expect(panel.locator("#unlock")).toBeVisible();
  await expect(panel.locator("#unlock").getByRole("alert")).toBeEmpty(); // it didn't lock by itself
  await kavach.unlock();
  await expect(panel.locator("#logins")).toContainText("shop");
  await expect(panel.locator("#details")).toBeEmpty();
});

test("after restoring over a vault that is locked, you also land where you unlock it", async () => {
  const { backup } = await kavach.ask({ do: "export_vault" });
  await kavach.ask({ do: "lock" });
  const panel = await kavach.openPanel();
  const form = await fillRestore(panel, { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(backup!) }, PASSPHRASE);
  await form.getByRole("button", { name: "Restore" }).click();
  await form.getByRole("button", { name: "Really replace your vault?" }).click();
  await expect(panel.locator("#unlock").getByText("Restored. Unlock it")).toBeVisible();
  await expect(panel.locator("#unlock").getByLabel("Passphrase", { exact: true })).toBeFocused();
});

test("a double press doesn't answer the question it brings up", async () => {
  const { backup } = await kavach.ask({ do: "export_vault" });
  const file = { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(backup!) };
  await kavach.ask({ do: "save_detail", detail: { kind: "NAME", values: ["Newer Than Backup"] } });
  const panel = await kavach.openPanel();
  const form = await fillRestore(panel, file, PASSPHRASE);
  await form.getByRole("button", { name: "Restore" }).dblclick();
  await expect(form.getByRole("button", { name: "Really replace your vault?" })).toBeEnabled();

  await fillRestore(panel, file, PASSPHRASE); // typing takes the question back
  await form.getByLabel("The backup's passphrase").focus();
  await panel.keyboard.press("Enter");
  await panel.keyboard.press("Enter");
  await panel.keyboard.down("Enter");
  await panel.waitForTimeout(1200);
  await panel.keyboard.down("Enter"); // held down, so it repeats
  await panel.keyboard.up("Enter");
  await panel.waitForTimeout(1000);
  expect((await kavach.ask({ do: "entries" })).entries!.details[0]!.values).toEqual(["Newer Than Backup"]);

  await kavach.ask({ do: "lock" });
  await panel.getByText("Forgot your passphrase?").click();
  await panel.locator("#delete-vault").dblclick();
  await expect(panel.locator("#delete-vault")).toBeEnabled();
  expect((await kavach.ask({ do: "status" })).vault).toBe("locked");
});
