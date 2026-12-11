import type { Page } from "@playwright/test";

/** Reads the settings record the viewer keeps in IndexedDB. */
export function storedSettings(page: Page): Promise<unknown> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("ninoxdocumentviewer");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("kv")) return resolve(undefined);
          const get = db.transaction("kv").objectStore("kv").get("settings");
          get.onsuccess = () => {
            resolve(get.result);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );
}

/**
 * Replaces the settings record in IndexedDB, as an older viewer version would have left it.
 * Reload the page afterwards so the viewer reads it.
 */
export function writeStoredSettings(page: Page, settings: Record<string, unknown>): Promise<void> {
  return page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("ninoxdocumentviewer");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const put = db.transaction("kv", "readwrite").objectStore("kv").put(value, "settings");
          put.onsuccess = () => {
            db.close();
            resolve();
          };
          put.onerror = () => reject(put.error);
        };
      }),
    settings,
  );
}
