// Waits until the page has stopped changing, so that the result of a click can be seen.
import { SETTLE_MS, STILL_MS } from "../../shared/config.ts";

/** Some pages never stop, so it also ends after 5 seconds. */
export async function waitUntilStill(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  let quiet = setTimeout(resolve, STILL_MS);
  const observer = new MutationObserver(() => {
    clearTimeout(quiet);
    quiet = setTimeout(resolve, STILL_MS);
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  const giveUp = setTimeout(resolve, SETTLE_MS);

  await promise;
  observer.disconnect();
  clearTimeout(quiet);
  clearTimeout(giveUp);
}
