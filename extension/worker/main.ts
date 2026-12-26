// Starts the worker, and connects its parts to Chrome's events.
import type { PanelAnswer, PanelRequest } from "../panel-messages.ts";
import { startLink } from "./link.ts";
import { handleRequest } from "./router.ts";

const CONNECT_ALARM = "connect";

const link = startLink(handleRequest, async () => {}); // nothing is remembered between sessions yet

// An alarm wakes the worker even after Chrome has stopped it.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CONNECT_ALARM) void link.connect();
});
void createConnectAlarm();

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onMessage.addListener((request: PanelRequest, sender, sendResponse) => {
  // Only Kavach's own pages may ask. A script inside a web page has that page's origin instead.
  if (sender.origin !== location.origin) return;
  void answer(request).then(sendResponse);
  return true; // keeps the channel open for the answer
});

async function answer(request: PanelRequest): Promise<PanelAnswer> {
  if (request.do === "pair") {
    const code = await link.pair();
    return { status: link.status(), code };
  }
  if (request.do === "opened") await link.connect();
  return { status: link.status() };
}

async function createConnectAlarm(): Promise<void> {
  // Creating it again would restart its 30 seconds, so only do it when it's missing.
  if (await chrome.alarms.get(CONNECT_ALARM)) return;
  await chrome.alarms.create(CONNECT_ALARM, { periodInMinutes: 0.5 });
}
