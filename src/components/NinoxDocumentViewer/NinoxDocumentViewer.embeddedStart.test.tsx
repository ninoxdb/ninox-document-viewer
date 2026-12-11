/**
 * An embedded viewer (`file` prop) never shows the start screen while it waits for storage, and
 * its file opens without waiting for the library; a standalone viewer keeps the start screen.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "../../lib/i18n";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { fakePlatform, flush, makePdf, renderViewer } from "../../test/renderViewer";
import { NinoxDocumentViewer, type NinoxDocumentViewerHandle } from "./NinoxDocumentViewer";

const t = createTranslator("en-US");

/** Memory store whose library reads are answered by `libraryGet`. */
function storageWithLibrary(libraryGet: () => Promise<unknown>): KeyValueStore {
  const store = createMemoryStore();
  return { ...store, get: (key) => (key.startsWith("library:") ? libraryGet() : store.get(key)) };
}

const startScreen = () => [
  screen.queryByRole("heading", { name: t("dropTitle") }),
  screen.queryByRole("button", { name: t("openFile") }),
  screen.queryByText(t("samples")),
  screen.queryByText(t("supportedFormats")),
];

afterEach(() => vi.restoreAllMocks());

describe("NinoxDocumentViewer embedded start", { timeout: 30000 }, () => {
  it("shows the loading indicator, not the start screen, while the library never loads", async () => {
    const ref = createRef<NinoxDocumentViewerHandle>();
    render(
      <NinoxDocumentViewer
        ref={ref}
        file={{ bytes: await makePdf(), name: "doc.pdf" }}
        storage={storageWithLibrary(() => new Promise(() => {}))}
        titleBar={false}
        platform={fakePlatform()}
        samples={[{ name: "sample.pdf", url: "/sample.pdf" }]}
      />,
    );

    expect(startScreen().filter(Boolean)).toEqual([]);
    expect(screen.getByText(t("loading"))).toBeInTheDocument();

    await waitFor(() => expect(ref.current?.store.getState().status).toBe("ready"), {
      timeout: 8000,
    });
    expect(startScreen().filter(Boolean)).toEqual([]);
  });

  it("opens the file although the library reads never resolve", async () => {
    const viewer = await renderViewer({
      file: { bytes: await makePdf(), name: "doc.pdf" },
      storage: storageWithLibrary(() => new Promise(() => {})),
    });

    expect(viewer.store.getState().status).toBe("ready");
    expect(document.querySelector(".ndv-page")).not.toBeNull();
  });

  it("opens the file and only warns when the library read rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failure = new Error("host down");
    const viewer = await renderViewer({
      file: { bytes: await makePdf(), name: "doc.pdf" },
      storage: storageWithLibrary(() => Promise.reject(failure)),
    });
    await flush();

    expect(viewer.store.getState().status).toBe("ready");
    expect(warn).toHaveBeenCalledWith("NinoxDocumentViewer: library not loaded", failure);
  });

  it("keeps the start screen without a file", async () => {
    await renderViewer({ samples: [{ name: "sample.pdf", url: "/sample.pdf" }] });

    expect(screen.getByRole("heading", { name: t("dropTitle") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("openFile") })).toBeInTheDocument();
    expect(screen.getByText(t("samples"))).toBeInTheDocument();
    expect(screen.getByText(t("supportedFormats"))).toBeInTheDocument();
  });
});
