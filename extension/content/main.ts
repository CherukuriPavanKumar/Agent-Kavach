// The script Kavach adds to the page in its tab. It runs apart from the page's own scripts,
// which can't see its variables or call it. It only answers the worker.
import type { ContentMessage } from "../content-messages.ts";
import { readDocument } from "./read.ts";

const marked = globalThis as { kavachIsHere?: true };

// The worker adds this script before each read, so on most pages it is already here.
if (!marked.kavachIsHere) {
  marked.kavachIsHere = true;
  chrome.runtime.onMessage.addListener((message: ContentMessage, _sender, sendResponse) => {
    if (message.do !== "read") return;
    void readDocument().then(sendResponse, () => sendResponse(null));
    return true; // keeps the channel open for the answer
  });
}
