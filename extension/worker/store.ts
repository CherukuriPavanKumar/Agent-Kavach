// Saves values in Chrome. "local" stays on disk until the extension is removed.
// "session" is only in memory: it survives a worker stop, and is gone when Chrome closes.

export type Store = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
};

export const localStore = chromeStore(chrome.storage.local);
export const sessionStore = chromeStore(chrome.storage.session);

function chromeStore(area: chrome.storage.StorageArea): Store {
  // Kavach's script inside a web page has no reason to read either one, so neither is open to it.
  void area.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  return {
    get: async (key) => (await area.get(key))[key],
    set: (key, value) => area.set({ [key]: value }),
    remove: (key) => area.remove(key),
    keys: async () => Object.keys(await area.get()),
  };
}
