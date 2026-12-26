const PORT = 47821;
const WAIT_SECONDS = 45; // Chrome stops an idle worker after about 30

function onClick(name, check) {
  const button = document.getElementById(name);
  const result = document.getElementById(`${name}-result`);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await check((text) => (result.textContent = text));
    } catch (error) {
      result.textContent = `FAILED: ${error.message}`;
    }
    button.disabled = false;
  });
}

onClick("connect", async (show) => {
  show("Connecting...");
  const { reply, error } = await chrome.runtime.sendMessage({ do: "connect", port: PORT });
  show(reply === "pong" ? "PASSED. Connected: pong" : `FAILED: ${error}`);
});

onClick("storage", async (show) => {
  const value = crypto.randomUUID();
  const before = await chrome.runtime.sendMessage({ do: "store", value });

  // Say nothing to the worker while waiting, or Chrome would keep it running.
  for (let left = WAIT_SECONDS; left > 0; left--) {
    show(`Waiting for Chrome to stop the worker: ${left} s`);
    await new Promise((next) => setTimeout(next, 1000));
  }

  const after = await chrome.runtime.sendMessage({ do: "read" });
  if (after.value !== value) show("FAILED: the value was lost");
  else if (after.run === before.run) show("NOT PROVEN: Chrome didn't stop the worker. Close its DevTools and try again.");
  else show("PASSED. Value kept, worker restarted");
});
