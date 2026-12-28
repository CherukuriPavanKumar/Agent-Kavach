// Finds a way to log out, also in a menu that is closed now. The agent isn't told about it.
import { isLogOut } from "../worker/log-out.ts";
import { isLike } from "./own.ts";

const TO_CLICK = "a, button, input:is([type=submit], [type=button]), [role=button], [role=link], [role=menuitem]";

export function canLogOut(root: Document | ShadowRoot = document): boolean {
  return Array.from(root.querySelectorAll("*")).some((element) => {
    if (isLike(element, TO_CLICK) && isLogOut(wordsOf(element))) return true;
    const inside = element instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(element) : null;
    return inside !== null && canLogOut(inside);
  });
}

function wordsOf(element: Element): string {
  const ownWords = element instanceof HTMLInputElement ? element.value : element.textContent;
  return [ownWords, element.getAttribute("aria-label"), element.getAttribute("title")].join(" · ");
}
