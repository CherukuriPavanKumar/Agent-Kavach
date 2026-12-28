// The unlocked screen: the lists of logins and details, and the forms to add or change them.
import type { Entries } from "../panel-messages.ts";
import type { Detail, DetailInput, DetailKind, LoginInfo } from "../worker/vault.ts";
import { ask, onSecondPress, onSubmit, problemOf } from "./ask.ts";

const loginList = document.querySelector<HTMLElement>("#logins")!;
const loginForm = document.querySelector<HTMLFormElement>("#login")!;
const loginTitle = loginForm.querySelector("h3")!;
const removeCode = loginForm.querySelector<HTMLElement>("#remove-code")!;
const detailList = document.querySelector<HTMLElement>("#details")!;
const detailForm = document.querySelector<HTMLFormElement>("#detail")!;
const detailTitle = detailForm.querySelector("h3")!;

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
}

function showEntries(entries: Entries): void {
  loginList.replaceChildren(...entries.logins.map(loginRow));
  detailList.replaceChildren(...entries.details.map(detailRow));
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
    if (login.codeDigits) field(loginForm, "code").placeholder = "Leave empty to keep the saved one";
    removeCode.hidden = !login.codeDigits;
    field(loginForm, "name").focus();
  };
  const remove = async () => {
    await ask({ do: "delete_login", id: login.id });
    if (editedLogin === login.id) loginForm.reset();
  };
  const about = [...login.sites, "Password: ••••••••", ...(login.codeDigits ? ["One-time codes: ••••••"] : [])];
  return row(loginForm, login.name, about, edit, remove);
}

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
    await ask({ do: "delete_detail", label: detail.label });
    if (editedDetail === detail.label) detailForm.reset();
  };
  return row(detailForm, `[${detail.label}]`, detail.values, edit, remove);
}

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
});

// ---- Small helpers ----

type Work = () => Promise<void>;

/** One saved entry with its Edit and Delete buttons. A problem with either is shown in the form below the list. */
function row(form: HTMLFormElement, title: string, about: string[], edit: Work, remove: Work): HTMLElement {
  const showProblem = (error: Error) => (problemOf(form).textContent = error.message);
  const item = document.createElement("li");
  const name = document.createElement("strong");
  name.textContent = title;
  const facts = about.map((line) => {
    const fact = document.createElement("div");
    fact.textContent = line;
    return fact;
  });

  const editButton = button("Edit", () => edit().catch(showProblem));
  const deleteButton = button("Delete");
  onSecondPress(deleteButton, "Really delete?", () => remove().catch(showProblem));
  item.append(name, ...facts, editButton, deleteButton);
  return item;
}

function button(label: string, work?: () => Promise<unknown>): HTMLButtonElement {
  const made = document.createElement("button");
  made.type = "button";
  made.textContent = label;
  if (work) made.addEventListener("click", () => void work());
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
