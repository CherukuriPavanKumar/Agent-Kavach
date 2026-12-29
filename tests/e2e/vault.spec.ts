import { test, expect, type Page } from "@playwright/test";
import { ExtensionLink } from "../../server/link.ts";
import { refuse } from "../../shared/refusals.ts";
import { startKavach } from "./harness.ts";
import { openTab } from "./shared.ts";

const PASSPHRASE = "maple-tiger-ocean-violin-desk";
const never = new AbortController().signal;

let kavach: Awaited<ReturnType<typeof startKavach>>;
let link: ExtensionLink | null = null;

test.beforeEach(async () => {
  kavach = await startKavach();
  await kavach.pair(); // a new user connects first, and then chooses a passphrase
});
test.afterEach(async () => {
  await link?.close();
  link = null;
  await kavach.close();
});

async function createVault(panel: Page) {
  await panel.getByLabel("New passphrase").fill(PASSPHRASE);
  await panel.getByLabel("Type it again").fill(PASSPHRASE);
  await panel.getByRole("button", { name: "Create my vault" }).click();
  await expect(panel.getByRole("button", { name: "Lock now" })).toBeVisible();
  await openTab(panel, "Vault");
}

async function addLogin(panel: Page) {
  await panel.getByRole("button", { name: "Add a login" }).click();
  const form = panel.getByRole("form", { name: "Login" });
  await form.getByLabel("Name, which the agent sees").fill("shop");
  await form.getByLabel("Sites").fill("https://shop.example/login\nhttps://www.shop.example");
  await form.getByLabel("Username").fill("priya.s");
  await form.getByLabel("Password").fill("S3cret!pass");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(panel.locator("#logins")).toContainText("shop");
}

test("the vault stays open through a worker stop, and locks on request and on restart", async () => {
  test.setTimeout(90_000);
  link = new ExtensionLink({ port: kavach.port });
  let panel = await kavach.openPanel();
  await createVault(panel);
  await addLogin(panel);
  expect(await link.send({ tool: "read_page" }, never)).toEqual(refuse("no_page"));

  await kavach.stopWorker();
  await panel.reload();
  await expect(panel.locator("#logins")).toContainText("https://www.shop.example");
  expect(await link.send({ tool: "read_page" }, never)).toEqual(refuse("no_page"));

  await panel.getByRole("button", { name: "Lock now" }).click();
  await expect(panel.getByRole("button", { name: "Unlock" })).toBeVisible();
  await expect(panel.locator("#logins")).toBeEmpty(); // gone from the panel, not just hidden
  expect(await link.send({ tool: "read_page" }, never)).toEqual(refuse("locked"));

  await panel.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await panel.getByRole("button", { name: "Unlock" }).click();
  await expect(panel.locator("#logins")).toContainText("shop");

  await kavach.restartBrowser(); // it was unlocked when Chrome closed
  panel = await kavach.openPanel();
  await expect(panel.getByRole("button", { name: "Unlock" })).toBeVisible();
  await panel.getByLabel("Passphrase", { exact: true }).fill("maple-tiger-ocean-violin-dusk");
  await panel.getByRole("button", { name: "Unlock" }).click();
  await expect(panel.locator("#unlock").getByRole("alert")).toHaveText("That passphrase isn't right.");
  await panel.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await panel.getByRole("button", { name: "Unlock" }).click();
  await expect(panel.locator("#logins")).toContainText("shop");
});

test("creating a vault asks for the same strong passphrase twice", async () => {
  const panel = await kavach.openPanel();
  await expect(panel.locator("#create").getByText("can't be recovered")).toBeVisible();
  await panel.getByRole("button", { name: "Suggest one" }).click();
  await expect(panel.locator("#suggestion")).toHaveText(/^[a-z]+(-[a-z]+){4,}$/);

  const first = panel.getByLabel("New passphrase");
  const second = panel.getByLabel("Type it again");
  const create = panel.getByRole("button", { name: "Create my vault" });
  await first.fill(PASSPHRASE);
  await second.fill(`${PASSPHRASE}s`);
  await create.click();
  await expect(panel.locator("#create").getByRole("alert")).toHaveText("The two passphrases are different.");

  await first.fill("too short");
  await second.fill("too short");
  await create.click();
  await expect(panel.locator("#create").getByRole("alert")).toContainText("at least 16 characters");
});

test("a login can be changed without the panel ever receiving its password", async () => {
  const panel = await kavach.openPanel();
  await createVault(panel);
  await addLogin(panel);

  const form = panel.getByRole("form", { name: "Login" });
  await panel.locator("#logins").getByRole("button", { name: "Edit login shop" }).click();
  await expect(form.getByLabel("Username")).toHaveValue("priya.s");
  await expect(form.getByLabel("Sites")).toHaveValue("https://shop.example\nhttps://www.shop.example");
  await expect(form.getByLabel("Password")).toHaveValue("");
  await form.getByLabel("Name, which the agent sees").fill("Bad Name");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText("small letters");
  await form.getByLabel("Name, which the agent sees").fill("my-shop");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(panel.locator("#logins")).toContainText("my-shop");
  await expect(form).toBeHidden(); // the lists are back
  await panel.getByRole("button", { name: "Add a login" }).click();
  await expect(form.getByLabel("Name, which the agent sees")).toHaveValue(""); // ready for the next one
  await form.getByRole("button", { name: "Cancel" }).click();

  await panel.locator("#logins").getByRole("button", { name: "Edit login my-shop" }).click();
  await form.getByRole("button", { name: "Delete this login" }).click();
  await expect(panel.locator("#logins")).toContainText("my-shop"); // one click only asks
  await form.getByRole("button", { name: "Really delete this login?" }).click();
  await expect(form).toBeHidden();
  await expect(panel.locator("#logins")).toBeEmpty();
});

test("details show the labels the agent will see", async () => {
  const panel = await kavach.openPanel();
  await createVault(panel);

  const form = panel.getByRole("form", { name: "Detail" });
  const list = panel.locator("#details");
  for (const email of ["one@mail.example", "two@mail.example"]) {
    await panel.getByRole("button", { name: "Add a detail" }).click();
    await form.getByLabel("Kind").selectOption("EMAIL");
    await form.getByLabel("Values").fill(email);
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();
    await expect(list).not.toContainText(email); // only on show while you edit it
  }
  await expect(list.locator("li")).toContainText(["[MY_EMAIL]", "[MY_EMAIL_2]"]);

  await expect(list.locator("li").first()).toContainText("1 address");
  await list.getByRole("button", { name: "Edit detail MY_EMAIL", exact: true }).click();
  await expect(form.getByLabel("Values")).toHaveValue("one@mail.example");
  await expect(form.getByLabel("Kind")).toBeDisabled(); // its label depends on it
  await form.getByLabel("Values").fill("new@mail.example\nnewer@mail.example");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(list.locator("li").first()).toContainText("2 addresses");
  await expect(list.locator("li").first()).toContainText("[MY_EMAIL]");
});

test("two open panels don't undo each other's changes", async () => {
  const first = await kavach.openPanel(); // each Chrome window has its own side panel
  await createVault(first);
  const second = await kavach.openPanel();
  await openTab(second, "Vault");
  const save = async (panel: Page, kind: string, value: string) => {
    await panel.getByRole("button", { name: "Add a detail" }).click();
    const form = panel.getByRole("form", { name: "Detail" });
    await form.getByLabel("Kind").selectOption(kind);
    await form.getByLabel("Values").fill(value);
    await form.getByRole("button", { name: "Save" }).click();
  };
  await save(first, "EMAIL", "one@mail.example");
  await expect(second.locator("#details")).toContainText("[MY_EMAIL]");
  await save(second, "PHONE", "+91 98765 43210");
  for (const panel of [first, second]) {
    await expect(panel.locator("#details li")).toContainText(["[MY_EMAIL]", "[MY_PHONE]"]);
  }
});

test("a problem with Edit or Delete is shown", async () => {
  const panel = await kavach.openPanel();
  await createVault(panel);
  await addLogin(panel);
  const { entries } = await kavach.ask({ do: "entries" });
  // Another program or a damaged disk could do this. The list still shows the login, but it can't be opened.
  await panel.evaluate(async (id) => {
    const { vault } = await chrome.storage.local.get<{ vault: { logins: Record<string, unknown> } }>("vault");
    delete vault.logins[id];
    await chrome.storage.local.set({ vault });
  }, entries!.logins[0]!.id);
  await panel.locator("#logins").getByRole("button", { name: "Edit login shop" }).click();
  await expect(panel.locator("#vault-problem")).toHaveText("There is no such login.");
});

test("says why a half-filled form is gone when the vault locks by itself", async () => {
  const panel = await kavach.openPanel();
  await createVault(panel);
  await panel.getByRole("button", { name: "Add a login" }).click();
  await panel.getByRole("form", { name: "Login" }).getByLabel("Name, which the agent sees").fill("half-finished");
  await panel.evaluate(() => chrome.storage.session.set({ lastActive: Date.now() - 31 * 60_000 }));
  const unlock = panel.locator("#unlock");
  await expect(unlock.getByRole("alert")).toContainText("Anything you hadn't saved was cleared");

  await panel.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await unlock.getByRole("button", { name: "Unlock" }).click();
  await panel.getByRole("button", { name: "Lock now" }).click();
  await expect(unlock).toBeVisible();
  await expect(unlock.getByRole("alert")).toBeEmpty(); // you locked it, so there is nothing to explain
});

test("the panel recovers when the worker can't answer at first", async () => {
  const panel = await kavach.context.newPage();
  await panel.addInitScript(() => {
    const real = chrome.runtime.sendMessage.bind(chrome.runtime);
    let first = true;
    chrome.runtime.sendMessage = ((request: unknown) => {
      if (!first) return real(request);
      first = false;
      return Promise.resolve({ problem: "Something went wrong inside Kavach." });
    }) as typeof chrome.runtime.sendMessage;
  });
  await panel.goto(`chrome-extension://${kavach.extensionId}/panel/panel.html`);
  await expect(panel.getByRole("button", { name: "Create my vault" })).toBeVisible();
  await expect(panel.locator("#status")).toHaveText("Paired. Waiting for an agent to start.");
});

test("a forgotten passphrase: start over, and stay paired", async () => {
  const panel = await kavach.openPanel();
  await createVault(panel);
  await addLogin(panel);
  await panel.getByRole("button", { name: "Lock now" }).click();

  await panel.getByText("Forgot your passphrase?").click();
  const startOver = panel.locator("#unlock").getByRole("button", { name: "Delete this vault" });
  await startOver.click();
  await expect(panel.locator("#unlock")).toBeVisible(); // it asks again first
  await panel.locator("#unlock").getByRole("button", { name: "Really delete everything?" }).click();
  await createVault(panel);
  await expect(panel.locator("#logins")).toBeEmpty();
  await expect(panel.locator("#status")).toHaveText("Paired. Waiting for an agent to start.");
});
