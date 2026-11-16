import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "../lib/i18n";
import type { LibraryItem } from "../lib/storage/library";
import { createMemoryStore, type KeyValueStore } from "../lib/storage/kvStore";
import { fakePlatform } from "../test/renderViewer";
import { ViewerController } from "./controller.browser";
import { ViewerRuntime } from "./runtime.browser";
import { createViewerStore } from "./store";

const item = (id: string): LibraryItem => ({
  id,
  name: id,
  createdAt: "2026-01-01T00:00:00.000Z",
  appearance: { kind: "text", label: id, color: "#000000" },
});

/** A controller whose stored signatures are `stored`, read only after `release()`. */
function setup(stored: LibraryItem[]) {
  const memory = createMemoryStore();
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const writes: unknown[] = [];
  const storage = {
    ...memory,
    get: async (key: string) => {
      if (key.startsWith("library:")) await gate;
      return key === "library:signatures" ? stored : undefined;
    },
    set: async (key: string, value: unknown) => {
      if (key === "library:signatures") writes.push(value);
      return memory.set(key, value);
    },
  };
  const store = createViewerStore();
  const controller = new ViewerController(
    store,
    new ViewerRuntime(),
    fakePlatform() as never,
    null,
    createTranslator("en-US"),
  );
  controller.attachStorage(storage);
  return { controller, store, writes, release };
}

describe("ViewerController.saveLibrary during the library load", () => {
  it("keeps the stored signatures when a save is made before they are loaded", async () => {
    const { controller, store, writes, release } = setup([item("old")]);
    const load = controller.loadLibrary();
    const save = controller.saveLibrary("signatures", [item("new")]);
    release();
    await Promise.all([load, save]);

    expect(writes).toEqual([[item("old"), item("new")]]);
    expect(store.getState().library.signatures.map((i) => i.id)).toEqual(["old", "new"]);
  });

  it("writes the items as given once the library is loaded", async () => {
    const { controller, writes, release } = setup([item("old")]);
    release();
    await controller.loadLibrary();
    await controller.saveLibrary("signatures", [item("new")]);

    expect(writes).toEqual([[item("new")]]);
  });
});

function controllerOn(storage: KeyValueStore) {
  const store = createViewerStore();
  const controller = new ViewerController(
    store,
    new ViewerRuntime(),
    fakePlatform() as never,
    null,
    createTranslator("en-US"),
  );
  controller.attachStorage(storage);
  return { controller, store };
}

describe("ViewerController.saveLibrary around library problems", () => {
  it("does not bring back a signature deleted while the workspace stamps still load", async () => {
    const memory = createMemoryStore();
    const writes: unknown[] = [];
    const storage: KeyValueStore = {
      ...memory,
      get: async (key) =>
        key === "library:signatures"
          ? [item("a"), item("b")]
          : key === "library:workspace-stamps"
            ? new Promise(() => {})
            : undefined,
      set: async (key, value) => {
        if (key === "library:signatures") writes.push(value);
      },
    };
    const { controller, store } = controllerOn(storage);
    store.setState({ workspaceStamps: { canManage: false } });
    void controller.loadLibrary();
    await vi.waitFor(() => expect(store.getState().library.signatures).toHaveLength(2));

    await controller.saveLibrary("signatures", [item("a")]);

    expect(writes).toEqual([[item("a")]]);
  });

  it("writes nothing when the library cannot be read", async () => {
    const memory = createMemoryStore();
    const set = vi.fn(async () => undefined);
    const storage: KeyValueStore = {
      ...memory,
      get: async (key) => {
        if (key.startsWith("library:")) throw new Error("offline");
        return undefined;
      },
      set,
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { controller } = controllerOn(storage);
    await expect(controller.loadLibrary()).rejects.toThrow("offline");

    expect(await controller.saveLibrary("signatures", [item("new")])).toBe(false);
    expect(set).not.toHaveBeenCalled();
  });

  it("reads the library again for a save after a failed read, then keeps the stored items", async () => {
    const memory = createMemoryStore();
    let failures = 1;
    const writes: unknown[] = [];
    const storage: KeyValueStore = {
      ...memory,
      get: async (key) => {
        if (key.startsWith("library:") && failures-- > 0) throw new Error("blip");
        return key === "library:signatures" ? [item("old")] : undefined;
      },
      set: async (_key, value) => void writes.push(value),
    };
    const { controller } = controllerOn(storage);
    await expect(controller.loadLibrary()).rejects.toThrow("blip");

    expect(await controller.saveLibrary("signatures", [item("new")])).toBe(true);
    expect(writes).toEqual([[item("old"), item("new")]]);
  });
});
