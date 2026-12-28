// The small window that asks you something, or tells you that it is your turn, when the side panel is closed.
import { ask } from "../panel/ask.ts";
import { showQuestion } from "./question.ts";
import { showTurn } from "./turn.ts";

async function refresh(): Promise<void> {
  const answer = await ask({ do: "status" });
  if (!answer.question && !answer.turn) return window.close(); // answered, taken back or too late
  showQuestion(answer.question);
  showTurn(answer);
}

void refresh();
setInterval(() => void refresh().catch(() => {}), 1000); // the next try may work
