// A new ID each time Chrome starts this worker, so a test can tell whether it was restarted.
const run = crypto.randomUUID();

chrome.runtime.onInstalled.addListener(() => chrome.tabs.create({ url: "probe.html" }));

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  answer(message).then(sendResponse);
  return true; // keeps the channel open for the answer
});

async function answer(message) {
  if (message.do === "store") {
    await chrome.storage.session.set({ probe: message.value });
    return { run };
  }
  if (message.do === "read") {
    const { probe } = await chrome.storage.session.get("probe");
    return { run, value: probe };
  }
  if (message.do === "connect") return connect(message.port);
}

function connect(port) {
  return new Promise((done) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    const finish = (result) => {
      clearTimeout(timer);
      socket.close();
      done(result);
    };
    const timer = setTimeout(() => finish({ error: "no answer after 10 seconds" }), 10_000);
    socket.onopen = () => socket.send("ping");
    socket.onmessage = (event) => finish({ reply: event.data });
    socket.onerror = () => finish({ error: "the connection was refused or blocked" });
  });
}
