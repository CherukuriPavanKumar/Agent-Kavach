// Opens the welcome page when Kavach is new in this browser.

/** Chrome says "update" when Kavach is changed or reloaded. Whoever has a vault or a pairing isn't new either. */
export function watchInstall(): void {
  chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason !== "install") return;
    const saved = await chrome.storage.local.get(["vault", "pairingKey"]);
    if (Object.keys(saved).length === 0) await chrome.tabs.create({ url: chrome.runtime.getURL("welcome/welcome.html") });
  });
}
