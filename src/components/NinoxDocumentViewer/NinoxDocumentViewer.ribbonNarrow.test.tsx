/**
 * Narrow viewer (inline `<ninox-document-viewer>` in a small field): the tabs fall back from labels to icons
 * to one dropdown, and below 480 px Search and Info move into a "More" menu, so no control is lost.
 *
 * jsdom has no layout: widths come from a stubbed `getBoundingClientRect`, and a ResizeObserver
 * that measures once on `observe`.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { flush, makePdf, renderViewer, ribbon } from "../../test/renderViewer";

const TAB_LABELS = ["View", "Annotate", "Draw", "Insert", "Fill & Sign", "Forms"];

/** Widths of the head, the visible tab row and the two measuring copies (labels, icons). */
interface Widths {
  head: number;
  row: number;
  labels: number;
  icons: number;
}

const realResizeObserver = globalThis.ResizeObserver;

function stubLayout(widths: Widths): void {
  const entry = [{ contentRect: { width: 1280, height: 800 } }];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: (entries: unknown[]) => void) {}
      observe() {
        queueMicrotask(() => this.callback(entry));
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const measure = this.parentElement?.classList.contains("ndv-ribbon-measure");
    const width = this.classList.contains("ndv-ribbon-head")
      ? widths.head
      : measure
        ? this === this.parentElement!.firstElementChild &&
          this.parentElement!.childElementCount > 1
          ? widths.labels
          : widths.icons
        : this.classList.contains("ndv-ribbon-tabs")
          ? widths.row
          : 0;
    return new DOMRect(0, 0, width, 40);
  });
}

async function open(widths: Widths) {
  stubLayout(widths);
  const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });
  await flush();
  return viewer;
}

const head = () => ribbon().querySelector<HTMLElement>(".ndv-ribbon-head")!;
const headButton = (name: string | RegExp) => within(head()).queryByRole("button", { name });

afterEach(() => {
  vi.stubGlobal("ResizeObserver", realResizeObserver);
  vi.restoreAllMocks();
});

describe("narrow ribbon", { timeout: 30000 }, () => {
  it("keeps the labelled tabs, Search and Info while everything fits", async () => {
    await open({ head: 1000, row: 600, labels: 400, icons: 240 });

    expect(
      within(ribbon())
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(TAB_LABELS);
    expect(headButton("Search")).not.toBeNull();
    expect(headButton("Document information")).not.toBeNull();
    expect(headButton("More")).toBeNull();
  });

  it("shows icon-only tabs when only the icons fit", async () => {
    await open({ head: 700, row: 300, labels: 400, icons: 240 });

    const tabs = within(ribbon()).getAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("aria-label"))).toEqual(TAB_LABELS);
    expect(tabs[0]!.textContent).toBe("");
  });

  it("offers the tabs as a dropdown when not even the icons fit", async () => {
    await open({ head: 700, row: 150, labels: 400, icons: 240 });

    expect(within(ribbon()).queryByRole("tablist")).toBeNull();
    // A PDF opens on the Annotate tab.
    const trigger = headButton("Annotate")!;
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveTextContent("Annotate");

    fireEvent.click(trigger);
    const entries = screen.getAllByRole("menuitemradio");
    expect(entries.map((e) => e.textContent)).toEqual(TAB_LABELS);
    expect(screen.getByRole("menuitemradio", { name: "Annotate" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    fireEvent.click(screen.getByRole("menuitemradio", { name: "Draw" }));
    await flush();

    expect(headButton("Draw")).toHaveTextContent("Draw");
    expect(within(ribbon()).getByRole("toolbar", { name: "Draw" })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("moves Search and Info into a More menu below 480 px", async () => {
    await open({ head: 400, row: 90, labels: 400, icons: 240 });

    expect(headButton("Search")).toBeNull();
    expect(headButton("Document information")).toBeNull();

    fireEvent.click(headButton("More")!);
    const entries = screen.getAllByRole("menuitem").map((e) => e.textContent);
    expect(entries).toEqual(
      expect.arrayContaining([expect.stringContaining("Search"), "Document information"]),
    );

    fireEvent.click(screen.getByRole("menuitem", { name: /Search/ }));
    await flush();

    expect(screen.getByRole("searchbox")).toBeInTheDocument();
  });

  it("keeps the panel toggles reachable in the compact head", async () => {
    await open({ head: 400, row: 90, labels: 400, icons: 240 });

    expect(headButton("Toggle left panel")).not.toBeNull();
    expect(headButton("Toggle right panel")).not.toBeNull();
  });
});
