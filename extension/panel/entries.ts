// The unlocked screen: the lists of logins and details, and the forms to add or change them.
import type { Entries, PanelRequest } from "../panel-messages.ts";
import type { Detail, DetailKind, LoginInfo } from "../worker/vault.ts";
import { ask, onSubmit } from "./ask.ts";

const loginList = document.querySelector<HTMLElement>("#logins")!;
const loginForm = document.querySelector<HTMLFormElement>("#login")!;
const loginTitle = loginForm.querySelector("h3")!;
const detailList = document.querySelector<HTMLElement>("#details")!;
const detailForm = document.querySelector<HTMLFormElement>("#detail")!;
const detailTitle = detailForm.querySelector("h3")!;

let details: Detail[] = []; // as last listed, because they are saved as a whole list
let editedLogin: string | undefined; // the ID, while the form is changing a saved login
let editedDetail = ""; // the label, while the form is changing a saved detail

export async function loadEntries(): Promise<void> {
  showEntries((await ask({ do: "entries" })).entries!);
}

/** Removes everything personal from the page. For when the vault locks. */
export function clearEntries(): void {
  showEntries({ logins: [], details: [] });
  loginForm.reset();
  detailForm.reset();
}

function showEntries(entries: Entries): void {
  details = entries.details;
  loginList.replaceChildren(...entries.logins.map(loginRow));
  detailList.replaceChildren(...entries.details.map(detailRow));
}

/** Asks the worker to change something, then shows the new lists. */
async function change(request: PanelRequest): Promise<void> {
  showEntries((await ask(request)).entries!);
}

// ---- Logins ----

function loginRow(login: LoginInfo): HTMLElement {
  const edit = async () => {
    const { username } = await ask({ do: "username", id: login.id });
    loginForm.reset();
    editedLogin = login.id;
    loginTitle.textContent = `Change ${login.name}`;
    field(loginForm, "name").value = login.name;
    field(loginForm, "sites").value = login.sites.join("\n");
    field(loginForm, "username").value = username!;
    field(loginForm, "password").placeholder = "Leave empty to keep the saved one";
    field(loginForm, "name").focus();
  };
  const remove = async () => {
    await change({ do: "delete_login", id: login.id });
    if (editedLogin === login.id) loginForm.reset();
  };
  return row(login.name, [...login.sites, "Password: ••••••••"], edit, remove);
}

onSubmit(loginForm, async (fields) => {
  const login = {
    id: editedLogin,
    name: text(fields, "name"),
    sites: lines(fields, "sites"),
    username: text(fields, "username"),
    password: text(fields, "password"),
  };
  await change({ do: "save_login", login });
  loginForm.reset();
});

loginForm.addEventListener("reset", () => {
  editedLogin = undefined;
  loginTitle.textContent = "Add a login";
  field(loginForm, "password").placeholder = "";
});

// ---- My details ----

function detailRow(detail: Detail): HTMLElement {
  const edit = async () => {
    detailForm.reset();
    editedDetail = detail.label;
    detailTitle.textContent = `Change [${detail.label}]`;
    field(detailForm, "kind").value = detail.kind;
    field(detailForm, "kind").disabled = true; // the label is made from the kind, and never changes
    field(detailForm, "values").value = detail.values.join("\n");
    field(detailForm, "values").focus();
  };
  const remove = async () => {
    await change({ do: "save_details", details: details.filter(({ label }) => label !== detail.label) });
    if (editedDetail === detail.label) detailForm.reset();
  };
  return row(`[${detail.label}]`, detail.values, edit, remove);
}

onSubmit(detailForm, async (fields) => {
  const kind = field(detailForm, "kind").value as DetailKind; // FormData leaves out a disabled field
  const detail: Detail = { label: editedDetail, kind, values: lines(fields, "values") };
  const list = editedDetail
    ? details.map((saved) => (saved.label === editedDetail ? detail : saved))
    : [...details, detail];
  await change({ do: "save_details", details: list });
  detailForm.reset();
});

detailForm.addEventListener("reset", () => {
  editedDetail = "";
  detailTitle.textContent = "Add a detail";
  field(detailForm, "kind").disabled = false;
});

// ---- Small helpers ----

/** One saved entry with its Edit and Delete buttons. */
function row(title: string, about: string[], edit: () => Promise<void>, remove: () => Promise<void>): HTMLElement {
  const item = document.createElement("li");
  const name = document.createElement("strong");
  name.textContent = title;
  const facts = about.map((line) => {
    const fact = document.createElement("div");
    fact.textContent = line;
    return fact;
  });

  const editButton = button("Edit", edit);
  const deleteButton = button("Delete", async () => {
    if (deleteButton.textContent === "Delete") deleteButton.textContent = "Really delete?";
    else await remove();
  });
  item.append(name, ...facts, editButton, deleteButton);
  return item;
}

function button(label: string, work: () => Promise<void>): HTMLButtonElement {
  const made = document.createElement("button");
  made.type = "button";
  made.textContent = label;
  made.addEventListener("click", () => void work());
  return made;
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
