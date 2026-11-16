import { describe, expect, it, vi } from "vitest";
import { currentOnly, fakeVersioningHost } from "../test/versioning";
import { createViewerStore } from "./store";
import { refreshVersions, versionEntries } from "./versions";

describe("versionEntries", () => {
  it("returns the loaded list", () => {
    const list = currentOnly();
    expect(versionEntries(list)).toBe(list);
  });

  it.each([null, "error"] as const)("returns no entries for %j", (versions) => {
    expect(versionEntries(versions)).toEqual([]);
  });
});

describe("refreshVersions", () => {
  it("stores the host's list", async () => {
    const store = createViewerStore();
    const host = fakeVersioningHost({ entries: currentOnly() });

    await refreshVersions(store, host);

    expect(store.getState().versions).toEqual(currentOnly());
  });

  it("stores 'error' when the host fails", async () => {
    const store = createViewerStore();
    const host = fakeVersioningHost();
    host.list.mockRejectedValueOnce(new Error("offline"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await refreshVersions(store, host);

    expect(store.getState().versions).toBe("error");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
