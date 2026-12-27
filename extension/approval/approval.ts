// The small window that asks you something when the side panel is closed.
import { ask } from "../panel/ask.ts";
import { showQuestion } from "./question.ts";

async function refresh(): Promise<void> {
  const { question } = await ask({ do: "status" });
  if (question) showQuestion(question);
  else window.close(); // answered, taken back or too late
}

void refresh();
setInterval(() => void refresh().catch(() => {}), 1000); // the next try may work
