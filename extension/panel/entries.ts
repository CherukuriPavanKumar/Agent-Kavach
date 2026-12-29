// The Vault tab: the lists of logins and details, and a form in their place while you add or change one.
import type { Entries, PanelRequest } from "../panel-messages.ts";
import type { Detail, DetailInput, DetailKind, LoginInfo } from "../worker/vault.ts";
import { ask, onSecondPress, onSubmit, problemOf } from "./ask.ts";
import { element } from "./element.ts";

const vault = document.querySelector<HTMLElement>("#your-vault")!;
const vaultProblem = document.querySelector<HTMLElement>("#vault-problem")!;
const loginList = document.querySelector<HTMLElement>("#logins")!;
const loginForm = document.querySelector<HTMLFormElement>("#login")!;
const loginTitle = loginForm.querySelector("h2")!;
const removeCode = loginForm.querySelector<HTMLElement>("#remove-code")!;
const deleteLogin = loginForm.querySelector<HTMLButtonElement>("#delete-login")!;
const detailList = document.querySelector<HTMLElement>("#details")!;
const detailForm = document.querySelector<HTMLFormElement>("#detail")!;
const detailTitle = detailForm.querySelector("h2")!;
const deleteDetail = detailForm.querySelector<HTMLButtonElement>("#delete-detail")!;

let editedLogin: string | undefined; // the ID, while the form is changing a saved login
let editedDetail: string | undefined; // the label, while the form is changing a saved detail

export async function loadEntries(): Promise<void> {
  showEntries((await ask({ do: "entries" })).entries!);
}

/** Removes everything personal from the page. For when the vault locks. */
export function clearEntries(): void {
  showEntries({ logins: [], details: [] });
  loginForm.reset();
  detailForm.reset();
  vaultProblem.textContent = "";
}

export function hasLogins(): boolean {
  return loginList.childElementCount > 0;
}

/** Shows a form instead of the lists. A form closes when it is reset, so after "Save", "Cancel" and a lock. */
function openForm(form: HTMLFormElement): void {
  vaultProblem.textContent = "";
  vault.hidden = true;
  form.hidden = false;
  form.querySelector<HTMLElement>("input, select:enabled, textarea")!.focus({ preventScroll: true });
  form.parentElement!.scrollTo(0, 0); // so that you see which form it is
}

function closeForm(form: HTMLFormElement): void {
  if (form.hidden) return;
  form.hidden = true;
  vault.hidden = false;
  vault.querySelector("button")!.focus(); // so that the keyboard doesn't start at the top again
}

function showEntries(entries: Entries): void {
  loginList.replaceChildren(...entries.logins.map(loginRow));
  detailList.replaceChildren(...entries.details.map(detailRow));
}

// ---- Logins ----

function loginRow(login: LoginInfo): HTMLElement {
  const tile = element("span", login.name.slice(0, 1));
  tile.className = "tile gold";
  tile.ariaHidden = "true";
  const about = element("span", "", element("strong", login.name), ...login.sites.map((site) => element("small", site)));
  const code = element("small", "One-time code");
  code.className = "code";
  return row(`Edit login ${login.name}`, [tile, about, ...(login.codeDigits ? [code] : [])], async () => {
    const { username } = await ask({ do: "username", id: login.id });
    loginForm.reset();
    editedLogin = login.id;
    loginTitle.textContent = `Change ${login.name}`;
    field(loginForm, "name").value = login.name;
    field(loginForm, "sites").value = login.sites.join("\n");
    field(loginForm, "username").value = username!;
    field(loginForm, "password").placeholder = "Leave empty to keep the saved one";
    if (login.codeDigits) field(loginForm, "code").placeholder = "Leave empty to keep the saved one";
    removeCode.hidden = !login.codeDigits;
    deleteLogin.hidden = false;
    openForm(loginForm);
  });
}

document.querySelector("#add-login")!.addEventListener("click", () => openForm(loginForm));

onSecondPress(deleteLogin, "Really delete this login?", () => remove(loginForm, { do: "delete_login", id: editedLogin! }));

onSubmit(loginForm, async (fields) => {
  const login = {
    id: editedLogin,
    name: text(fields, "name"),
    sites: lines(fields, "sites"),
    username: text(fields, "username"),
    password: text(fields, "password"),
    code: text(fields, "code"),
    removeCode: fields.has("removeCode"),
  };
  await ask({ do: "save_login", login });
  loginForm.reset();
});

loginForm.addEventListener("reset", () => {
  editedLogin = undefined;
  loginTitle.textContent = "Add a login";
  field(loginForm, "password").placeholder = "";
  field(loginForm, "code").placeholder = "";
  removeCode.hidden = true;
  deleteLogin.hidden = true;
  deleteLogin.textContent = "Delete this login"; // it may have asked whether you are sure
  closeForm(loginForm);
});

// ---- My details ----

const units: Record<DetailKind, [one: string, many: string]> = {
  NAME: ["spelling", "spellings"], EMAIL: ["address", "addresses"], PHONE: ["number", "numbers"], ADDRESS: ["spelling", "spellings"], OTHER: ["value", "values"],
};

/** What is behind the label is only on show while you edit it. */
function detailRow(detail: Detail): HTMLElement {
  const count = detail.values.length;
  const about = element("small", `${count} ${units[detail.kind][count === 1 ? 0 : 1]}`);
  return row(`Edit detail ${detail.label}`, [element("strong", `[${detail.label}]`), about], async () => {
    detailForm.reset();
    editedDetail = detail.label;
    detailTitle.textContent = `Change [${detail.label}]`;
    field(detailForm, "kind").value = detail.kind;
    field(detailForm, "kind").disabled = true; // the label is made from the kind, and never changes
    field(detailForm, "values").value = detail.values.join("\n");
    deleteDetail.hidden = false;
    openForm(detailForm);
  });
}

document.querySelector("#add-detail")!.addEventListener("click", () => openForm(detailForm));

onSecondPress(deleteDetail, "Really delete this detail?", () => remove(detailForm, { do: "delete_detail", label: editedDetail! }));

onSubmit(detailForm, async (fields) => {
  const kind = field(detailForm, "kind").value as DetailKind; // FormData leaves out a disabled field
  const detail: DetailInput = { label: editedDetail, kind, values: lines(fields, "values") };
  await ask({ do: "save_detail", detail });
  detailForm.reset();
});

detailForm.addEventListener("reset", () => {
  editedDetail = undefined;
  detailTitle.textContent = "Add a detail";
  field(detailForm, "kind").disabled = false;
  deleteDetail.hidden = true;
  deleteDetail.textContent = "Delete this detail";
  closeForm(detailForm);
});

// ---- Small helpers ----

/** One saved entry. The whole row is a button that opens it. */
function row(label: string, inside: HTMLElement[], edit: () => Promise<void>): HTMLElement {
  const made = element("button", "", ...inside);
  made.type = "button";
  made.className = "row";
  made.ariaLabel = label;
  made.addEventListener("click", () => {
    vaultProblem.textContent = "";
    edit().catch((error: Error) => (vaultProblem.textContent = error.message));
  });
  return element("li", "", made);
}

async function remove(form: HTMLFormElement, request: PanelRequest): Promise<void> {
  try {
    await ask(request);
    form.reset();
  } catch (error) {
    problemOf(form).textContent = (error as Error).message;
  }
}

function field(form: HTMLFormElement, name: string): HTMLInputElement {
  return form.elements.namedItem(name) as HTMLInputElement;
}

function text(fields: FormData, name: string): string {
  return String(fields.get(name) ?? "");
}

function lines(fields: FormData, name: string): string[] {
  return text(fields, name)
    .split("\n")
    .filter((line) => line.trim() !== "");
}
