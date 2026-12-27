// The script Kavach adds to the page in its tab. It runs apart from the page's own scripts,
// which can't see its variables or call it. It only answers the worker.
import type { ContentMessage, Timed } from "../content-messages.ts";
import { clickItem, describeClick } from "./click.ts";
import { elementOf, labelOf } from "./describe.ts";
import { describeEnter, pressEnter } from "./enter.ts";
import { describeField, fillItem, takesText } from "./fill.ts";
import { look } from "./look.ts";
import { readDocument } from "./read.ts";
import { waitUntilStill } from "./still.ts";

const marked = globalThis as { kavachIsHere?: true };

// The worker adds this script before each read, so on most pages it is already here.
if (!marked.kavachIsHere) {
  marked.kavachIsHere = true;
  chrome.runtime.onMessage.addListener((message: ContentMessage & Timed, _sender, answer) => {
    if (Date.now() > message.until) return; // the page was stuck, and the worker has given up on this
    switch (message.do) {
      case "read":
        void readDocument().then(answer, () => answer(null));
        return true; // keeps the channel open for the answer
      case "look":
        void look().then(answer, () => answer(null));
        return true;
      case "settle":
        void waitUntilStill().then(() => answer(true));
        return true;
      case "describe_click":
        answer(describeClick(message.localId));
        return;
      case "click":
        clickItem(message.localId, message.expected, answer);
        return;
      case "describe_enter":
        answer(describeEnter(message.localId));
        return;
      case "press_enter":
        pressEnter(message.localId, message.expected, answer);
        return;
      case "describe_field": {
        const field = describeField(message.localId);
        answer(field && { field, label: labelOf(elementOf(message.localId)!), takesText: takesText(message.localId, message.text) });
        return;
      }
      case "fill":
        answer(fillItem(message.localId, message.value, message.expected, message.isPrivate));
        return;
    }
  });
}
