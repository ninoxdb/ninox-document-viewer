import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStore, createMemoryStore } from "./kvStore";

describe("createMemoryStore", () => {
  it("returns undefined for a key that was never set", async () => {
    const store = createMemoryStore();

    expect(await store.get("missing")).toBeUndefined();
  });

  it("returns a stored value", async () => {
    const store = createMemoryStore();

    await store.set("settings", { zoom: 2 });

    expect(await store.get("settings")).toEqual({ zoom: 2 });
  });

  it("stores falsy values such as null and 0", async () => {
    const store = createMemoryStore();

    await store.set("nothing", null);
    await store.set("zero", 0);

    expect(await store.get("nothing")).toBeNull();
    expect(await store.get("zero")).toBe(0);
  });

  it("overwrites an existing value", async () => {
    const store = createMemoryStore();
    await store.set("key", "first");

    await store.set("key", "second");

    expect(await store.get("key")).toBe("second");
  });

  it("isolates stored values from later changes to the original and the result", async () => {
    const store = createMemoryStore();
    const value = { list: [1] };
    await store.set("key", value);

    value.list.push(2);
    const read = (await store.get("key")) as { list: number[] };
    read.list.push(3);

    expect(await store.get("key")).toEqual({ list: [1] });
  });

  it("removes a value", async () => {
    const store = createMemoryStore();
    await store.set("key", "value");

    await store.remove("key");

    expect(await store.get("key")).toBeUndefined();
  });

  it("ignores removing a key that does not exist", async () => {
    const store = createMemoryStore();

    await expect(store.remove("missing")).resolves.toBeUndefined();
  });

  it("does not share data between stores", async () => {
    const first = createMemoryStore();
    const second = createMemoryStore();

    await first.set("key", "value");

    expect(await second.get("key")).toBeUndefined();
  });
});

describe("createIndexedDbStore", () => {
  let idb: IDBFactory;

  beforeEach(() => {
    idb = new IDBFactory();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns undefined for a key that was never set", async () => {
    const store = await createIndexedDbStore("test-db", idb);

    expect(await store.get("missing")).toBeUndefined();
  });

  it("stores, overwrites and removes values", async () => {
    const store = await createIndexedDbStore("test-db", idb);

    await store.set("key", { zoom: 2 });
    const first = await store.get("key");
    await store.set("key", { zoom: 3 });
    const second = await store.get("key");
    await store.remove("key");

    expect(first).toEqual({ zoom: 2 });
    expect(second).toEqual({ zoom: 3 });
    expect(await store.get("key")).toBeUndefined();
  });

  it("keeps data when the database is opened again", async () => {
    const writer = await createIndexedDbStore("test-db", idb);
    await writer.set("key", "persisted");

    const reader = await createIndexedDbStore("test-db", idb);

    expect(await reader.get("key")).toBe("persisted");
  });

  it("separates data by database name", async () => {
    const first = await createIndexedDbStore("first-db", idb);
    const second = await createIndexedDbStore("second-db", idb);

    await first.set("key", "value");

    expect(await second.get("key")).toBeUndefined();
  });

  it("uses the global IndexedDB and the ninoxdocumentviewer database by default", async () => {
    vi.stubGlobal("indexedDB", idb);

    const store = await createIndexedDbStore();
    await store.set("key", "value");

    expect((await idb.databases()).map((db) => db.name)).toEqual(["ninoxdocumentviewer"]);
  });

  it("rejects when the database cannot be opened", async () => {
    const newer = idb.open("test-db", 2);
    await new Promise((resolve) => (newer.onsuccess = resolve));
    newer.result.close();

    const result = createIndexedDbStore("test-db", idb);

    await expect(result).rejects.toMatchObject({ name: "VersionError" });
  });

  it("rejects writes of values that cannot be cloned", async () => {
    const store = await createIndexedDbStore("test-db", idb);

    const result = store.set("key", () => undefined);

    await expect(result).rejects.toMatchObject({ name: "DataCloneError" });
  });
});
