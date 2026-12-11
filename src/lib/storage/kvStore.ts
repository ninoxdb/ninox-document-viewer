/**
 * Minimal async key/value store. The browser uses IndexedDB; desktop or mobile
 * shells can provide their own implementation (e.g. Electron store, Capacitor Preferences).
 */
export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

/**
 * Creates a store that only lives in memory. Used in tests and as fallback when
 * IndexedDB is unavailable (e.g. some private browsing modes).
 *
 * @returns An empty in-memory store.
 */
export function createMemoryStore(): KeyValueStore {
  const data = new Map<string, unknown>();
  return {
    get: async (key) => (data.has(key) ? structuredClone(data.get(key)) : undefined),
    set: async (key, value) => {
      data.set(key, structuredClone(value));
    },
    remove: async (key) => {
      data.delete(key);
    },
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Creates a store backed by an IndexedDB object store. No cookies are used.
 *
 * @param dbName - Database name; one per app so hosts can isolate data.
 * @param idb - IndexedDB factory, injectable for tests.
 * @returns The store.
 * @throws When IndexedDB cannot be opened; callers fall back to {@link createMemoryStore}.
 */
export async function createIndexedDbStore(
  dbName = "ninoxdocumentviewer",
  idb: IDBFactory = indexedDB,
): Promise<KeyValueStore> {
  const open = idb.open(dbName, 1);
  open.onupgradeneeded = () => open.result.createObjectStore("kv");
  const db = await request(open);
  const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
    request(fn(db.transaction("kv", mode).objectStore("kv")));
  return {
    get: (key) => run("readonly", (s) => s.get(key)),
    set: async (key, value) => {
      await run("readwrite", (s) => s.put(value, key));
    },
    remove: async (key) => {
      await run("readwrite", (s) => s.delete(key));
    },
  };
}
