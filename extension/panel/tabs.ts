// The three tabs, Now, Vault and Record, and the Settings page behind them. One is on show at a time.
export type View = "now" | "vault" | "record" | "settings";

const views = new Map((["now", "vault", "record", "settings"] as const).map((name) => [name, document.querySelector<HTMLElement>(`#view-${name}`)!]));
const tabs = document.querySelector<HTMLElement>("#tabs")!;

let shown: View = "now";
let before: View = "now"; // where "Back" in Settings goes

export function openView(view: View): void {
  if (view === "settings" && shown !== "settings") before = shown;
  shown = view;
  document.body.dataset.view = view;
  for (const [name, box] of views) box.hidden = name !== view;
  for (const button of tabs.querySelectorAll("button")) {
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

export function viewNow(): View {
  return shown;
}

/** The tabs are for an open vault, and they make room for a question. What you were typing in another tab stays there. */
export function showTabs(isShown: boolean): void {
  tabs.hidden = !isShown;
}

/** A button anywhere with "data-view" opens that view, or the one before Settings. */
document.addEventListener("click", (event) => {
  const view = (event.target as Element).closest<HTMLElement>("button[data-view]")?.dataset.view;
  if (view) openView(view === "back" ? before : (view as View));
});
