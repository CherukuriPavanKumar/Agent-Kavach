// The small window that asks you something, or tells you that it is your turn, when the side panel is closed.
import type { PanelAnswer } from "../panel-messages.ts";
import { act, onAnswer } from "../panel/ask.ts";
import { showState, showTrouble } from "../panel/header.ts";
import { stateOf } from "../panel/state.ts";
import { showQuestion } from "./question.ts";
import { showTurn } from "./turn.ts";

const lock = document.querySelector<HTMLButtonElement>("#lock")!;

function show(answer: PanelAnswer): void {
  if (!answer.question && !answer.turn) return window.close(); // answered, taken back or too late
  showTrouble(false);
  showState(stateOf(answer));
  lock.hidden = answer.vault !== "unlocked";
  showQuestion(answer.question, answer.pass !== undefined);
  showTurn(answer);
}

onAnswer(show);
lock.addEventListener("click", () => void act({ do: "lock" }));

function refresh(): void {
  act({ do: "status" }).catch(() => {
    showTrouble(true); // the next try may work
    showState(stateOf(null));
  });
}
refresh();
setInterval(refresh, 1000);
