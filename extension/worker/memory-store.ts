// For tests only: a Store in memory.
import type { Store } from "./store.ts";

/** Like Chrome's, it keeps copies, so changing a value later changes nothing saved. */
export function memoryStore() {
  const saved = new Map<string, string>();
  const store: Store = {
    get: async (key) => (saved.has(key) ? JSON.parse(saved.get(key)!) : undefined),
    set: async (key, value) => void saved.set(key, JSON.stringify(value)),
    remove: async (key) => void saved.delete(key),
    keys: async () => [...saved.keys()],
  };
  return { ...store, text: () => JSON.stringify([...saved]) };
}
