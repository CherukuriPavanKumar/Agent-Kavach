// The page that a new user sees first. Its one button opens the side panel, which Chrome only allows after a press.
import { stepNumber } from "../../shared/start.ts";
import { drawShields } from "../panel/shield.ts";

const next = document.querySelector<HTMLElement>("#next")!;

drawShields();
document.querySelector("#step")!.textContent = stepNumber("add");

document.querySelector("#open")!.addEventListener("click", async () => {
  try {
    const { id } = await chrome.windows.getCurrent();
    await chrome.sidePanel.open({ windowId: id! });
    next.textContent = "Kavach is open, at the side. Go on there. You can close this page.";
  } catch {
    next.textContent = "Kavach didn't open. Press the puzzle icon beside the address bar, then “Agent Kavach”.";
  }
});
