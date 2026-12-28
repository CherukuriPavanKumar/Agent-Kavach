// The small Kavach window, for when the side panel is closed.
const PANEL = "panel/panel.html";
const WINDOW = "approval/approval.html";
const PANEL_CHECK_MS = 500;

/** Opens the window as soon as there is no panel, and closes it when it is done. */
export async function showWindow(done: AbortSignal, height: number, onClosedByUser: () => void): Promise<void> {
  while (!done.aborted && (await isOpen(PANEL))) await new Promise((resolve) => setTimeout(resolve, PANEL_CHECK_MS));
  if (done.aborted) return;
  const created = await chrome.windows.create({ url: WINDOW, type: "popup", width: 420, height });
  const onRemoved = (id: number) => {
    if (id === created?.id) onClosedByUser();
  };
  chrome.windows.onRemoved.addListener(onRemoved);
  if (!done.aborted) await new Promise((resolve) => done.addEventListener("abort", resolve, { once: true }));
  chrome.windows.onRemoved.removeListener(onRemoved);
  if (created?.id !== undefined) await chrome.windows.remove(created.id);
}

export function isWindowOpen(): Promise<boolean> {
  return isOpen(WINDOW);
}

async function isOpen(page: string): Promise<boolean> {
  return (await chrome.runtime.getContexts({ documentUrls: [chrome.runtime.getURL(page)] })).length > 0;
}
