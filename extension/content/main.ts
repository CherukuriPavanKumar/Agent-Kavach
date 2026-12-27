// The script Kavach adds to the page in its tab. It runs apart from the page's own scripts,
// which can't see its variables or call it. It only answers the worker.
import type { ContentMessage } from "../content-messages.ts";
import { clickItem, describeClick } from "./click.ts";
import { describeField, fillItem, takesText } from "./fill.ts";
import { readDocument } from "./read.ts";
import { waitUntilStill } from "./still.ts";

const marked = globalThis as { kavachIsHere?: true };

// The worker adds this script before each read, so on most pages it is already here.
if (!marked.kavachIsHere) {
  marked.kavachIsHere = true;
  chrome.runtime.onMessage.addListener((message: ContentMessage, _sender, answer) => {
    switch (message.do) {
      case "read":
        void readDocument().then(answer, () => answer(null));
        return true; // keeps the channel open for the answer
      case "settle":
        void waitUntilStill().then(() => answer(true));
        return true;
      case "describe_click":
        answer(describeClick(message.localId));
        return;
      case "click":
        clickItem(message.localId, message.expected, answer);
        return;
      case "describe_field": {
        const field = describeField(message.localId);
        answer(field && { field, takesText: takesText(message.localId, message.text) });
        return;
      }
      case "fill":
        answer(fillItem(message.localId, message.value, message.expected, message.isPrivate));
        return;
    }
  });
}
