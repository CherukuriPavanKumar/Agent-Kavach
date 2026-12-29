// Starts the worker, and connects its parts to Chrome's events.
import type { TypingMessage } from "../content-messages.ts";
import type { PanelRequest } from "../panel-messages.ts";
import { createBorder } from "./border.ts";
import { forgetItems } from "./items.ts";
import { noteOnTheWay } from "./hand-over.ts";
import { createHandoff } from "./handoff.ts";
import { startLink } from "./link.ts";
import { watchLoads } from "./load-problem.ts";
import { forgetLabels } from "./outgoing.ts";
import { createPanelAnswers } from "./panel-answers.ts";
import { createPassLog } from "./pass-log.ts";
import { createPassKeeper } from "./pass.ts";
import { createRecord } from "./record.ts";
import { dropPassRequest } from "./request-pass.ts";
import { createRouter } from "./router.ts";
import { createAgentSession } from "./session.ts";
import { localStore, sessionStore } from "./store.ts";
import { forgetTabs, noteOpened } from "./tabs.ts";
import { createVault } from "./vault.ts";
import { watchInstall } from "./welcome.ts";
import { forgetTyping, noteTyping, watchNewPage, watchNewTab } from "./your-typing.ts";

const CONNECT_ALARM = "connect";
const LOCK_ALARM = "lock";
const PASS_ALARM = "pass";

const vault = createVault({ local: localStore, session: sessionStore, now: Date.now });
const record = createRecord(sessionStore);
const agent = createAgentSession({ local: localStore, session: sessionStore });
const pass = createPassKeeper({ local: localStore, session: sessionStore, agent, now: Date.now, setAlarm: setPassAlarm });
const border = createBorder({ session: sessionStore, agent });
const handoff = createHandoff({ session: sessionStore, agent, now: Date.now });
const passLog = createPassLog(sessionStore);
const router = createRouter(vault, record, pass, passLog, border, handoff);
const link = startLink(router.handleRequest, (id) => agent.arrive(id, () => router.startSession(forgetSession)));
const answer = createPanelAnswers(vault, link, record, pass, passLog, border, handoff, agent);

/** No pass, no tabs, no item numbers, no labels, and nothing that was read or that you typed. */
async function forgetSession(): Promise<void> {
  dropPassRequest();
  await pass.end("new_session");
  await handoff.forget();
  await forgetTabs();
  await forgetItems();
  await forgetLabels();
  await forgetTyping();
  await border.forgetSession();
}

// An alarm wakes the worker even after Chrome has stopped it.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CONNECT_ALARM) void link.connect();
  if (alarm.name === LOCK_ALARM) void vault.state(); // locks the vault if its time is up
  if (alarm.name === PASS_ALARM) void pass.current(); // ends the pass if its time is up
});
void createAlarm(CONNECT_ALARM, 0.5);
void createAlarm(LOCK_ALARM, 1);

// Chrome only says this when a page opened the tab, not when you open an empty one.
chrome.webNavigation.onCreatedNavigationTarget.addListener(({ sourceTabId, tabId }) => {
  void noteOpened(sourceTabId, tabId).then(() => watchNewTab(tabId, handoff));
});

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, documentId, url }) => {
  void watchNewPage(tabId, documentId, handoff);
  if (frameId === 0) noteOnTheWay(tabId, url, { handoff, vault, border });
});

watchLoads();
watchInstall();

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onMessage.addListener((request: PanelRequest | TypingMessage, sender, sendResponse) => {
  if (request.do === "you_typed") { // the one thing that Kavach's script inside a web page may tell
    void noteTyping(request, sender, { handoff, vault }).then(sendResponse, () => sendResponse(null));
    return true;
  }
  // Only Kavach's own pages may ask. A script inside a web page has that page's origin instead.
  if (sender.origin !== location.origin) return;
  void answer(request).then(sendResponse, () => sendResponse({ problem: "Something went wrong inside Kavach." }));
  return true; // keeps the channel open for the answer
});

async function setPassAlarm(when: number | null): Promise<void> {
  if (when === null) await chrome.alarms.clear(PASS_ALARM);
  else await chrome.alarms.create(PASS_ALARM, { when }); // Chrome may be late, so each request also checks the time
}

async function createAlarm(name: string, minutes: number): Promise<void> {
  // Creating it again would restart its time, so only do it when it's missing.
  if (await chrome.alarms.get(name)) return;
  await chrome.alarms.create(name, { periodInMinutes: minutes });
}
