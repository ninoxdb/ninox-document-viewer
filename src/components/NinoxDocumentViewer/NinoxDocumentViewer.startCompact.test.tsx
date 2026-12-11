/**
 * Start page in small boxes and in upload mode (spec ninoxdocumentviewer-upload-start-compact):
 * AC-A the formats are a collapsed <details> only with `onPickFile`; AC-B `data-compact` follows
 * the page's own box. The CSS (one-line drop zone, touch sizes) cannot be checked in jsdom.
 */
import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "../../lib/i18n";
import { renderViewer } from "../../test/renderViewer";

const t = createTranslator("en-US");
const startPage = () => document.querySelector<HTMLElement>(".ndv-empty-state")!;

describe("start page formats (AC-A)", () => {
  it("collapses the formats in a <details> in upload mode", async () => {
    await renderViewer({ onPickFile: vi.fn() });

    const details = startPage().querySelector("details")!;
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")!.textContent).toBe(t("supportedFormats"));
    expect(within(details).getByText("PDF")).toBeInTheDocument();
    expect(within(startPage()).getByRole("button", { name: t("openFile") })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: t("dropTitle") })).toBeInTheDocument();
  });

  it("keeps the formats visible without a <details> when the viewer opens files itself", async () => {
    await renderViewer();

    expect(startPage().querySelector("details")).toBeNull();
    expect(screen.getByRole("heading", { name: t("supportedFormats") })).toBeInTheDocument();
  });
});

describe("start page data-compact (AC-B)", () => {
  // The viewer's own observers read `contentRect`, so every callback gets a matching entry.
  type Callback = (entries: unknown[]) => void;
  const callbacks: Callback[] = [];
  const original = globalThis.ResizeObserver;
  let box = { height: 150, width: 300 };
  const disconnect = vi.fn();

  beforeEach(() => {
    callbacks.length = 0;
    disconnect.mockClear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: Callback) {
          callbacks.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect = disconnect;
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => box.height);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => box.width);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal("ResizeObserver", original);
  });

  const resize = (next: typeof box) => {
    box = next;
    const entry = { contentRect: { width: box.width, height: box.height } };
    act(() => callbacks.forEach((callback) => callback([entry])));
  };

  it("is set for a small box and removed for a large one", async () => {
    await renderViewer();

    resize({ height: 150, width: 800 });
    expect(startPage()).toHaveAttribute("data-compact");

    resize({ height: 600, width: 800 });
    expect(startPage()).not.toHaveAttribute("data-compact");

    resize({ height: 600, width: 300 });
    expect(startPage()).toHaveAttribute("data-compact");
  });

  it("is set again when the start page returns after loading (upload flow)", async () => {
    const viewer = await renderViewer({ onPickFile: vi.fn() });

    act(() => viewer.store.setState({ status: "loading" }));
    act(() => viewer.store.setState({ status: "empty" }));
    resize({ height: 150, width: 800 });

    expect(startPage()).toHaveAttribute("data-compact");
  });

  it("disconnects the observer when the viewer unmounts", async () => {
    const viewer = await renderViewer();

    viewer.unmount();

    expect(disconnect).toHaveBeenCalled();
  });

  it("is absent and does not throw without ResizeObserver", async () => {
    vi.stubGlobal("ResizeObserver", undefined);

    await renderViewer();

    expect(startPage()).not.toHaveAttribute("data-compact");
  });
});
