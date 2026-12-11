// Chrome storage is mocked in tests only; production code always talks to chrome.storage.sync.

export type StorageChange = {
  oldValue?: unknown;
  newValue?: unknown;
};

export type StorageChangeListener = (
  changes: Record<string, StorageChange>,
  areaName: string,
) => void;

export function createChromeStorageMock(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const listeners = new Set<StorageChangeListener>();

  const sync = {
    get(key: string): Promise<Record<string, unknown>> {
      return Promise.resolve(data.has(key) ? { [key]: data.get(key) } : {});
    },

    set(items: Record<string, unknown>): Promise<void> {
      const changes: Record<string, StorageChange> = {};

      for (const [key, value] of Object.entries(items)) {
        const oldValue = data.get(key);
        data.set(key, value);
        changes[key] = { oldValue, newValue: value };
      }

      for (const listener of listeners) listener(changes, "sync");
      return Promise.resolve();
    },
  };

  const storage = {
    sync,
    onChanged: {
      addListener(listener: StorageChangeListener): void {
        listeners.add(listener);
      },
      removeListener(listener: StorageChangeListener): void {
        listeners.delete(listener);
      },
    },
  };

  return {
    chrome: { storage },
    read(key: string): unknown {
      return data.get(key);
    },
    listenerCount(): number {
      return listeners.size;
    },
  };
}
