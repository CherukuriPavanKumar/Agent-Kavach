// What Kavach is doing now, for the colour of the card and the words at the top.
// The card may be emerald only when this says "working": see section 5 of the design brief.
import type { PanelAnswer } from "../panel-messages.ts";

/** "asking" is gold and "working" is emerald. The other two have no colour. */
export type State = { name: "asking" | "working" | "ended" | "quiet"; words: string };

/** Give null when the worker didn't answer. Then nothing is certain, so nothing looks protected. */
export function stateOf(answer: PanelAnswer | null): State {
  if (!answer) return { name: "quiet", words: "Not answering" };
  if (answer.question || answer.pairing) return { name: "asking", words: "Needs your answer" };
  if (answer.turn) return { name: "asking", words: "Your turn" };
  if (answer.vault === "none") return { name: "quiet", words: "No vault yet" };
  if (answer.vault === "locked") return { name: "quiet", words: "Locked" };
  if (answer.stopped) return { name: "ended", words: "Pass ended" };
  if (answer.status !== "connected") return { name: "quiet", words: "Not connected" };
  return answer.pass ? { name: "working", words: "Working" } : { name: "quiet", words: "No pass" };
}
