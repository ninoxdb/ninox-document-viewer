/**
 * Viewer UI round (spec-ui-round): right sidebar icon tabs (U1), resizable sidebars (U2),
 * thumbnail size in the Pages panel (U3) and the icon-only "Design mode" ribbon button (U7).
 *
 * jsdom has no layout: the viewer root width comes from `installViewerWidth` (1280 px unless set),
 * so the clamp `max = min(upper, floor(root / 2) − other open width)` is checked through the
 * separator's `aria-valuemax` and Home/End.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { SETTINGS_KEY, type ViewerSettings } from "../../lib/storage/settings";
import { ViewerRuntime } from "../../state/runtime.browser";
import { flush, makePdf, renderViewer, ribbon } from "../../test/renderViewer";
import { fakeVersioningHost, installViewerWidth, setViewerWidth } from "../../test/versioning";

installViewerWidth();

const RESIZE = "Resize panel";

async function openPdf(
  stored: Partial<ViewerSettings> | Record<string, unknown> = {},
  storage: KeyValueStore = createMemoryStore(),
  extra: Record<string, unknown> = {},
) {
  await storage.set(SETTINGS_KEY, stored);
  const viewer = await renderViewer({
    file: { bytes: await makePdf(3), name: "Report.pdf" },
    storage,
    versioning: fakeVersioningHost(),
    ...(extra as object),
  });
  await flush();
  return { ...viewer, storage };
}

async function storedSettings(storage: KeyValueStore): Promise<Record<string, unknown>> {
  return (await storage.get(SETTINGS_KEY)) as Record<string, unknown>;
}

const leftSidebar = () => screen.getByRole("complementary", { name: "Pages" });
const rightSidebar = () =>
  screen.getByRole("complementary", { name: /^(Properties|Comments|Form|Versions)$/ });
/** The resize handle of a sidebar; it sits on the sidebar's inner edge, inside the landmark. */
const handle = (sidebar: HTMLElement) => within(sidebar).getByRole("separator", { name: RESIZE });
const valueNow = (separator: HTMLElement) => Number(separator.getAttribute("aria-valuenow"));
const key = async (el: HTMLElement, name: string) => {
  fireEvent.keyDown(el, { key: name });
  await flush();
};

beforeEach(async () => {
  await setViewerWidth(1280);
});

const realIntersectionObserver = globalThis.IntersectionObserver;

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.IntersectionObserver = realIntersectionObserver;
});

describe("right sidebar tabs (U1)", { timeout: 30000 }, () => {
  const NAMES = ["Properties", "Comments", "Form", "Versions"];

  it("shows each tab as an icon with its name as accessible name and tooltip", async () => {
    await openPdf({ rightSidebar: { open: true, tab: "style" } });

    const tabs = within(within(rightSidebar()).getByRole("tablist")).getAllByRole("tab");
    expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual(NAMES);
    for (const tab of tabs) {
      expect(tab).toHaveAttribute("data-tooltip", tab.getAttribute("aria-label"));
      expect(tab.querySelector("svg")).not.toBeNull();
      expect(tab.textContent?.trim()).toBe("");
    }
  });

  it("marks the chosen tab with aria-selected and moves it on click", async () => {
    await openPdf({ rightSidebar: { open: true, tab: "style" } });
    const tab = (name: string) => within(rightSidebar()).getByRole("tab", { name });
    expect(tab("Properties")).toHaveAttribute("aria-selected", "true");

    fireEvent.click(tab("Comments"));
    await flush();

    expect(tab("Comments")).toHaveAttribute("aria-selected", "true");
    expect(tab("Properties")).toHaveAttribute("aria-selected", "false");
    expect(rightSidebar()).toHaveAccessibleName("Comments");
  });
});

describe("resizable sidebars (U2)", { timeout: 30000 }, () => {
  it("gives the left panel a focusable vertical separator with px values", async () => {
    await openPdf();

    const separator = handle(leftSidebar());

    expect(separator).toHaveAttribute("tabindex", "0");
    expect(separator).toHaveAttribute("aria-orientation", "vertical");
    expect(separator).toHaveAttribute("aria-valuenow", "264");
    expect(separator).toHaveAttribute("aria-valuemin", "160");
    expect(separator).toHaveAttribute("aria-valuemax", "480");
    expect(separator.getAttribute("aria-valuetext")).toMatch(/^264\s?px$/);
  });

  it("widens and narrows the left panel by 16 px with ArrowRight and ArrowLeft", async () => {
    const { store } = await openPdf();
    const separator = handle(leftSidebar());

    await key(separator, "ArrowRight");
    expect(valueNow(handle(leftSidebar()))).toBe(280);
    expect(store.getState().settings.leftSidebarWidth).toBe(280);

    await key(handle(leftSidebar()), "ArrowLeft");
    await key(handle(leftSidebar()), "ArrowLeft");
    expect(valueNow(handle(leftSidebar()))).toBe(248);
  });

  it("jumps to the minimum with Home and the maximum with End", async () => {
    await openPdf();

    await key(handle(leftSidebar()), "Home");
    expect(valueNow(handle(leftSidebar()))).toBe(160);
    await key(handle(leftSidebar()), "ArrowLeft");
    expect(valueNow(handle(leftSidebar()))).toBe(160);

    await key(handle(leftSidebar()), "End");
    expect(valueNow(handle(leftSidebar()))).toBe(480);
    await key(handle(leftSidebar()), "ArrowRight");
    expect(valueNow(handle(leftSidebar()))).toBe(480);
  });

  it("limits the left panel to half the root minus the open right sidebar", async () => {
    // 1280 / 2 − 312 = 328
    await openPdf({ rightSidebar: { open: true, tab: "style" } });

    expect(handle(leftSidebar())).toHaveAttribute("aria-valuemax", "328");
    await key(handle(leftSidebar()), "End");
    expect(valueNow(handle(leftSidebar()))).toBe(328);
  });

  it("lets the lower bound win when the computed maximum is below it", async () => {
    // 800 / 2 − 312 = 88 < 160
    await setViewerWidth(800);
    await openPdf({ rightSidebar: { open: true, tab: "style" } });

    expect(handle(leftSidebar())).toHaveAttribute("aria-valuemax", "160");
    await key(handle(leftSidebar()), "End");
    expect(valueNow(handle(leftSidebar()))).toBe(160);
  });

  it("clamps the right sidebar to 240 px and half the root minus the open left panel", async () => {
    // 1280 / 2 − 264 = 376
    await openPdf({ rightSidebar: { open: true, tab: "style" } });
    const separator = () => handle(rightSidebar());

    expect(separator()).toHaveAttribute("aria-orientation", "vertical");
    expect(separator()).toHaveAttribute("aria-valuenow", "312");
    expect(separator()).toHaveAttribute("aria-valuemin", "240");
    expect(separator()).toHaveAttribute("aria-valuemax", "376");

    await key(separator(), "Home");
    expect(valueNow(separator())).toBe(240);
    await key(separator(), "End");
    expect(valueNow(separator())).toBe(376);
  });

  it("changes the right sidebar by 16 px per arrow key, back and forth", async () => {
    await openPdf({ rightSidebar: { open: true, tab: "style" } });
    const separator = () => handle(rightSidebar());

    await key(separator(), "ArrowLeft");
    const moved = valueNow(separator());
    expect(Math.abs(moved - 312)).toBe(16);
    await key(separator(), "ArrowRight");
    expect(valueNow(separator())).toBe(312);
  });

  it("allows the right sidebar up to 560 px when the left panel is closed", async () => {
    await openPdf({
      leftSidebar: { open: false, tab: "pages", expanded: false },
      rightSidebar: { open: true, tab: "style" },
    });

    expect(handle(rightSidebar())).toHaveAttribute("aria-valuemax", "560");
  });

  it("persists both widths and restores them in the next session", async () => {
    const storage = createMemoryStore();
    const first = await openPdf({ rightSidebar: { open: true, tab: "style" } }, storage);
    await key(handle(leftSidebar()), "ArrowRight");
    await key(handle(rightSidebar()), "Home");
    first.unmount();

    expect(await storedSettings(storage)).toMatchObject({
      leftSidebarWidth: 280,
      rightSidebarWidth: 240,
    });

    await renderViewer({
      file: { bytes: await makePdf(3), name: "Report.pdf" },
      storage,
      versioning: fakeVersioningHost(),
    });
    await flush();
    expect(valueNow(handle(leftSidebar()))).toBe(280);
    expect(valueNow(handle(rightSidebar()))).toBe(240);
  });

  it("falls back to today's widths for invalid stored widths", async () => {
    await openPdf({
      leftSidebarWidth: 9999,
      rightSidebarWidth: "wide",
      rightSidebar: { open: true, tab: "style" },
    });

    expect(valueNow(handle(leftSidebar()))).toBe(264);
    expect(valueNow(handle(rightSidebar()))).toBe(312);
  });

  it("disables the left handle in the expanded pages grid", async () => {
    const { store } = await openPdf({
      leftSidebar: { open: true, tab: "pages", expanded: true },
      leftSidebarWidth: 300,
    });

    const separator = within(leftSidebar()).queryByRole("separator", { name: RESIZE });
    if (separator) {
      expect(separator).toHaveAttribute("aria-disabled", "true");
      await key(separator, "ArrowRight");
    }
    expect(store.getState().settings.leftSidebarWidth).toBe(300);
    // The handle exists again once the grid is collapsed.
    store.getState().setLeftSidebar({ expanded: false });
    await flush();
    expect(handle(leftSidebar())).not.toHaveAttribute("aria-disabled", "true");
  });

  it("shows no handle on screens up to 768 px (overlay sidebars)", async () => {
    const real = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => {
      const list = real(query);
      return query.includes("max-width: 768px") ? { ...list, matches: true } : list;
    });
    await setViewerWidth(700);
    const { store } = await openPdf();
    store.getState().openLeftTab("pages");
    store.getState().openRightTab("style");
    await flush();

    expect(screen.queryAllByRole("separator", { name: RESIZE })).toHaveLength(0);
  });
});

describe("thumbnail size (U3)", { timeout: 30000 }, () => {
  let requested: number[];

  beforeEach(() => {
    // Every thumbnail scrolls into view at once, so each one asks the runtime for its image.
    globalThis.IntersectionObserver = class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        setTimeout(() =>
          this.callback(
            [{ isIntersecting: true, target } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
        );
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
    requested = [];
    vi.spyOn(ViewerRuntime.prototype, "getThumbnail").mockImplementation(async (_page, width) => {
      requested.push(width);
      return "blob:thumb";
    });
  });

  const pagesPanel = () => within(leftSidebar()).getByRole("tabpanel", { name: "Pages" });
  const fitControl = () => within(pagesPanel()).getByLabelText("Fit width");
  const slider = () => within(pagesPanel()).getByRole("slider");
  const isOn = (el: HTMLElement) =>
    el.getAttribute("aria-pressed") === "true" ||
    el.getAttribute("aria-checked") === "true" ||
    (el as HTMLInputElement).checked === true;
  const lastRequest = () => requested.at(-1);

  it("defaults to Fit width", async () => {
    await openPdf();

    expect(isOn(fitControl())).toBe(true);
  });

  it.each([
    [150, 160],
    [160, 160],
    [81, 100],
    [300, 300],
  ])("requests a fixed width of %i px rounded up to %i px", async (size, width) => {
    await openPdf({ thumbnailSize: size });
    await flush(50);

    expect(requested.length).toBeGreaterThan(0);
    expect(new Set(requested)).toEqual(new Set([width]));
    expect(isOn(fitControl())).toBe(false);
  });

  it.each([200, 300, 400])(
    "fits the thumbnails to a %i px panel in 20 px steps",
    async (panelWidth) => {
      await openPdf({ thumbnailSize: "fit", leftSidebarWidth: panelWidth });
      await flush(50);

      const width = lastRequest()!;
      expect(width % 20).toBe(0);
      expect(width).toBeLessThanOrEqual(panelWidth);
      // Only the panel padding is left out.
      expect(width).toBeGreaterThanOrEqual(panelWidth - 60);
    },
  );

  it("re-requests fitted thumbnails after the panel was resized", async () => {
    await openPdf({ thumbnailSize: "fit", leftSidebarWidth: 200 });
    await flush(50);
    const before = lastRequest()!;

    for (let i = 0; i < 5; i++) await key(handle(leftSidebar()), "ArrowRight");
    await flush(50);

    expect(lastRequest()).toBeGreaterThanOrEqual(before + 60);
  });

  it("stores a fixed size chosen with the slider and Fit width again", async () => {
    const { store, storage, unmount } = await openPdf();
    if ((slider() as HTMLInputElement).disabled) fireEvent.click(fitControl());
    await flush();

    fireEvent.change(slider(), { target: { value: "150" } });
    fireEvent.pointerUp(slider());
    fireEvent.keyUp(slider(), { key: "ArrowRight" });
    await flush(50);

    expect(store.getState().settings.thumbnailSize).toBe(150);
    expect(lastRequest()).toBe(160);

    fireEvent.click(fitControl());
    await flush();
    expect(store.getState().settings.thumbnailSize).toBe("fit");

    fireEvent.change(slider(), { target: { value: "220" } });
    fireEvent.pointerUp(slider());
    await flush();
    unmount();
    expect(await storedSettings(storage)).toMatchObject({ thumbnailSize: 220 });
  });

  it("hides the control in the expanded grid, which keeps today's 120 px thumbnails", async () => {
    await openPdf({
      leftSidebar: { open: true, tab: "pages", expanded: true },
      thumbnailSize: 200,
    });
    await flush(50);

    expect(within(pagesPanel()).queryByRole("slider")).not.toBeInTheDocument();
    expect(within(pagesPanel()).queryByLabelText("Fit width")).not.toBeInTheDocument();
    expect(new Set(requested)).toEqual(new Set([120]));
  });
});

describe("ribbon Design mode button (U7)", { timeout: 30000 }, () => {
  it("is icon-only with name and tooltip 'Design mode' and keeps aria-pressed", async () => {
    // Form design needs a host that can save structure; otherwise the button is disabled (D-6).
    await openPdf({}, createMemoryStore(), { structuralSave: true });
    fireEvent.click(within(ribbon()).getByRole("tab", { name: "Forms" }));
    await flush();

    const button = within(ribbon()).getByRole("button", { name: "Design mode" });
    expect(button).toHaveAttribute("aria-label", "Design mode");
    expect(button).toHaveAttribute("data-tooltip", "Design mode");
    expect(button.textContent?.trim()).toBe("");
    expect(button).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(button);
    await flush();

    expect(within(ribbon()).getByRole("button", { name: "Design mode" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
