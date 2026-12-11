/**
 * Spec V8: Open shows an archived version read-only in a second viewer instance while the current
 * one stays mounted; Compare shows both side by side; below 1024 px the compare view falls back to
 * the Open view. U4 (spec-ui-round) amends Compare: sidebars, zoom, tool and ribbon tab are captured
 * and restored on exit, both panes start in Fit width and scroll/zoom independently (no sync), each
 * pane has a header label, ribbon/rail/sidebars/tool rows are hidden, the current pane is read-only
 * and Esc leaves compare except inside the version pane.
 *
 * The hidden current instance must be out of the accessibility tree (e.g. `hidden`), so queries
 * by role only see what the user sees.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { SETTINGS_KEY, type ViewerSettings } from "../../lib/storage/settings";
import {
  addCommentViaUi,
  chooseTool,
  flush,
  makePdf,
  openDialog,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import {
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  setViewerWidth,
  versionContent,
  versionItem,
  type FakeVersioningHost,
} from "../../test/versioning";

installViewerWidth();

const VERSION_3_BAR = /Version 3 · .+ · Ben Kurz/;

async function openPdf(
  versioning: FakeVersioningHost = fakeVersioningHost(),
  storage: KeyValueStore = createMemoryStore(),
) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(2), name: "Report.pdf" },
    versioning,
    storage,
  });
  await flush();
  return viewer;
}

/** Clicks an action of version `n` in the Versions panel. */
async function versionAction(n: number, action: "Open" | "Compare"): Promise<void> {
  const panel = await openVersionsTab();
  const row = await waitFor(() => versionItem(panel, n));
  fireEvent.click(within(row).getByRole("button", { name: action }));
  await flush(100);
}

const button = (name: string) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });

/** The document areas currently shown: one in the single views, two (left, right) in compare. */
const documentAreas = () => screen.getAllByRole("main");

function zoomText(area: HTMLElement): string {
  const select = within(area).getByRole("combobox", { name: "Zoom" }) as HTMLSelectElement;
  return select.selectedOptions[0]?.textContent ?? "";
}

function pageValue(area: HTMLElement): string {
  return (within(area).getByRole("textbox", { name: "Page" }) as HTMLInputElement).value;
}

describe("NinoxDocumentViewer version view (V8)", { timeout: 30000 }, () => {
  beforeEach(async () => {
    await setViewerWidth(1280);
  });

  describe("Open", () => {
    it("loads the version from the host and shows the bar 'Version k · date · user'", async () => {
      const versioning = fakeVersioningHost();
      await openPdf(versioning);

      await versionAction(3, "Open");

      expect(versioning.load).toHaveBeenCalledWith(3);
      expect(await screen.findByText(VERSION_3_BAR)).toBeInTheDocument();
    });

    it("keeps the label in the version bar next to its buttons", async () => {
      await openPdf();

      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);

      expect(button("Back to current").parentElement).toHaveTextContent(VERSION_3_BAR);
    });

    it("shows 'Unknown' in the bar for a version without a user name", async () => {
      await openPdf();

      await versionAction(2, "Open");

      expect(await screen.findByText(/Version 2 · .+ · Unknown/)).toBeInTheDocument();
    });

    it("shows the version read-only in place of the current document", async () => {
      await openPdf();

      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);

      expect(documentAreas()).toHaveLength(1);
      // A read-only viewer has only the View ribbon tab.
      expect(screen.getByRole("tab", { name: "View" })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Annotate" })).not.toBeInTheDocument();
    });

    it("offers Back to current, Restore and Compare for writers", async () => {
      await openPdf();

      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);

      expect(button("Back to current")).toBeInTheDocument();
      expect(button("Restore")).toBeInTheDocument();
      expect(button("Compare")).toBeInTheDocument();
    });

    it("offers readers no Restore", async () => {
      await openPdf(fakeVersioningHost({ canWrite: false }));

      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);

      expect(button("Back to current")).toBeInTheDocument();
      expect(queryButton("Restore")).not.toBeInTheDocument();
    });

    it("offers no Compare below 1024 px", async () => {
      await openPdf();
      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);

      await setViewerWidth(900);

      expect(queryButton("Compare")).not.toBeInTheDocument();
    });

    it("restores the opened version after confirming", async () => {
      const versioning = fakeVersioningHost();
      await openPdf(versioning);
      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);

      fireEvent.click(button("Restore"));
      const dialog = openDialog();
      expect(dialog).toHaveTextContent(
        "Restore version 3? The current state is kept as version 4.",
      );
      fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));

      await waitFor(() => expect(versioning.restore).toHaveBeenCalledWith(3));
    });

    it("returns to the current document with its unsaved changes kept", async () => {
      const viewer = await openPdf();
      await addCommentViaUi();
      const edited = viewer.doc();
      expect(viewer.handle.isChangedSinceOpen()).toBe(true);

      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);
      fireEvent.click(button("Back to current"));
      await flush();

      expect(screen.queryByText(VERSION_3_BAR)).not.toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Annotate" })).toBeInTheDocument();
      expect(viewer.doc()).toBe(edited);
      expect(viewer.handle.isChangedSinceOpen()).toBe(true);
    });
  });

  describe("Compare", () => {
    async function startCompare(viewer?: RenderedViewer) {
      viewer ??= await openPdf();
      await versionAction(3, "Compare");
      await waitFor(() => expect(documentAreas()).toHaveLength(2));
      const [left, right] = documentAreas();
      return { viewer, left, right };
    }

    /** Settings that compare captures and restores (U4a). */
    const captured = (viewer: RenderedViewer) => {
      const { settings, tool } = viewer.store.getState();
      return {
        leftOpen: settings.leftSidebar.open,
        rightOpen: settings.rightSidebar.open,
        zoomMode: settings.zoomMode,
        zoom: settings.zoom,
        tool,
        ribbonTab: settings.ribbonTab,
      };
    };

    it("shows the version (left, read-only) and the current document (right) side by side", async () => {
      await startCompare();

      expect(button("Exit compare")).toBeInTheDocument();
    });

    it("is reachable from the Open view", async () => {
      await openPdf();
      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);

      fireEvent.click(button("Compare"));

      await waitFor(() => expect(documentAreas()).toHaveLength(2));
    });

    it("closes both sidebars while comparing", async () => {
      const { viewer } = await startCompare();

      expect(viewer.store.getState().settings.leftSidebar.open).toBe(false);
      expect(viewer.store.getState().settings.rightSidebar.open).toBe(false);
      expect(screen.queryAllByRole("complementary")).toHaveLength(0);
    });

    it("restores sidebars, zoom mode, zoom, tool and ribbon tab on Exit compare", async () => {
      const storage = createMemoryStore();
      const viewer = await openPdf(fakeVersioningHost(), storage);
      viewer.store.getState().updateSettings({ zoomMode: "fit-page" });
      chooseTool("Draw", "Rectangle");
      await openVersionsTab();
      await flush();
      const before = captured(viewer);
      expect(before).toMatchObject({ leftOpen: true, rightOpen: true, ribbonTab: "draw" });

      await startCompare(viewer);
      expect(captured(viewer)).toMatchObject({
        leftOpen: false,
        rightOpen: false,
        zoomMode: "fit-width",
      });
      fireEvent.click(button("Exit compare"));
      await flush();

      expect(captured(viewer)).toEqual(before);
      viewer.unmount();
      const persisted = (await storage.get(SETTINGS_KEY)) as ViewerSettings;
      expect(persisted.leftSidebar.open).toBe(true);
      expect(persisted.rightSidebar.open).toBe(true);
      expect(persisted.zoomMode).toBe("fit-page");
      expect(persisted.ribbonTab).toBe("draw");
    });

    it("restores the captured state also on Back to current after a fallback", async () => {
      const viewer = await openPdf();
      viewer.store.getState().updateSettings({ zoomMode: "fit-page" });
      await openVersionsTab();
      const before = captured(viewer);

      await startCompare(viewer);
      expect(captured(viewer)).toMatchObject({ rightOpen: false, zoomMode: "fit-width" });
      await setViewerWidth(1000);
      await waitFor(() => expect(documentAreas()).toHaveLength(1));
      fireEvent.click(button("Back to current"));
      await flush();

      expect(captured(viewer)).toEqual(before);
    });

    it("starts both panes in Fit width of their own pane", async () => {
      const viewer = await openPdf();
      viewer.store.getState().updateSettings({ zoomMode: "fit-page" });

      const { left, right } = await startCompare(viewer);

      expect(viewer.store.getState().settings.zoomMode).toBe("fit-width");
      expect(zoomText(left)).toMatch(/Fit width$/);
      expect(zoomText(right)).toMatch(/Fit width$/);
    });

    it("zooms each pane on its own", async () => {
      const { left, right } = await startCompare();
      const leftBefore = zoomText(left);
      const rightBefore = zoomText(right);

      fireEvent.click(within(right).getByRole("button", { name: "Zoom in" }));
      await flush();
      expect(zoomText(right)).not.toBe(rightBefore);
      expect(zoomText(left)).toBe(leftBefore);

      fireEvent.click(within(left).getByRole("button", { name: "Zoom out" }));
      await flush();
      expect(zoomText(left)).not.toBe(leftBefore);
      expect(zoomText(right)).not.toBe(zoomText(left));
    });

    it("pages each pane on its own", async () => {
      const { left, right } = await startCompare();

      fireEvent.click(within(right).getByRole("button", { name: "Next page" }));
      await flush();
      expect(pageValue(right)).toBe("2");
      expect(pageValue(left)).toBe("1");

      fireEvent.click(within(left).getByRole("button", { name: "Next page" }));
      fireEvent.click(within(right).getByRole("button", { name: "Previous page" }));
      await flush();
      expect(pageValue(left)).toBe("2");
      expect(pageValue(right)).toBe("1");
    });

    it("labels the panes and keeps only the buttons in the version bar", async () => {
      await startCompare();

      const versionLabel = screen.getByText(/^Version 3 · .+ · Ben Kurz$/);
      const currentLabel = screen.getByText(/^Current version · 4 · .+ · Anna Berg$/);
      // Left pane label first, then the right one.
      expect(
        versionLabel.compareDocumentPosition(currentLabel) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.getAllByText(VERSION_3_BAR)).toHaveLength(1);
      const bar = button("Exit compare").parentElement!;
      expect(bar).not.toHaveTextContent(/Version 3|Current version/);
      expect(within(bar).getByRole("button", { name: "Restore" })).toBeInTheDocument();
    });

    it("hides ribbon, rail, sidebars and tool rows in both panes", async () => {
      await startCompare();

      expect(screen.queryAllByRole("tab")).toHaveLength(0);
      expect(document.querySelectorAll(".ndv-toolbar")).toHaveLength(0);
      expect(queryButton("Main menu")).not.toBeInTheDocument();
      expect(queryButton("Document information")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /full screen/i })).not.toBeInTheDocument();
      expect(queryButton("Toggle left panel")).not.toBeInTheDocument();
      expect(queryButton("Toggle right panel")).not.toBeInTheDocument();
    });

    it("keeps a status bar with page navigation and zoom in each pane", async () => {
      const { left, right } = await startCompare();

      for (const area of [left, right]) {
        expect(within(area).getByRole("textbox", { name: "Page" })).toBeInTheDocument();
        expect(within(area).getByRole("button", { name: "Next page" })).toBeInTheDocument();
        expect(within(area).getByRole("combobox", { name: "Zoom" })).toBeInTheDocument();
        expect(within(area).getByRole("button", { name: "Zoom in" })).toBeInTheDocument();
      }
    });

    it("keeps the current document read-only while comparing", async () => {
      const viewer = await openPdf();
      chooseTool("Annotate", "Comment");
      const count = viewer.doc()!.annotations.length;

      const { right } = await startCompare(viewer);
      const page = right.querySelector<HTMLElement>(".ndv-page")!;
      fireEvent.pointerDown(page, { button: 0, pointerId: 1, clientX: 20, clientY: 20, detail: 1 });
      fireEvent.pointerUp(page, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
      await flush();

      expect(viewer.doc()!.annotations).toHaveLength(count);
      expect(viewer.handle.isChangedSinceOpen()).toBe(false);
    });

    it("returns to the single current view on Exit compare", async () => {
      await startCompare();

      fireEvent.click(button("Exit compare"));
      await flush();

      expect(documentAreas()).toHaveLength(1);
      expect(screen.getByRole("tab", { name: "Annotate" })).toBeInTheDocument();
      expect(screen.queryByText(VERSION_3_BAR)).not.toBeInTheDocument();
    });

    it("leaves compare on Esc in the current pane", async () => {
      const { right } = await startCompare();

      fireEvent.keyDown(right, { key: "Escape" });
      await flush();

      expect(documentAreas()).toHaveLength(1);
    });

    it("leaves compare on Esc outside both panes", async () => {
      await startCompare();

      fireEvent.keyDown(document.body, { key: "Escape" });
      await flush();

      expect(documentAreas()).toHaveLength(1);
    });

    it("stays in compare on Esc in the version pane", async () => {
      const { left } = await startCompare();

      fireEvent.keyDown(left, { key: "Escape" });
      await flush();

      expect(documentAreas()).toHaveLength(2);
    });

    it("falls back to the Open view of the version when the viewer gets narrower than 1024 px", async () => {
      await startCompare();

      await setViewerWidth(1000);

      await waitFor(() => expect(documentAreas()).toHaveLength(1));
      expect(screen.getByText(VERSION_3_BAR)).toBeInTheDocument();
      expect(button("Back to current")).toBeInTheDocument();
      expect(queryButton("Exit compare")).not.toBeInTheDocument();
    });
  });

  describe("VD2 Delete in the version bar", () => {
    const openBar = () => button("Back to current").parentElement!;
    const compareBar = () => button("Exit compare").parentElement!;

    async function openVersion3(versioning: FakeVersioningHost) {
      const viewer = await openPdf(versioning);
      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);
      return viewer;
    }

    async function compareVersion3(versioning: FakeVersioningHost) {
      const viewer = await openPdf(versioning);
      await versionAction(3, "Compare");
      await waitFor(() => expect(documentAreas()).toHaveLength(2));
      return viewer;
    }

    function confirmDelete(bar: HTMLElement): HTMLElement {
      fireEvent.click(within(bar).getByRole("button", { name: "Delete" }));
      const dialog = openDialog();
      expect(dialog).toHaveTextContent("Delete version 3? This cannot be undone.");
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      return dialog;
    }

    it("offers Delete next to Restore in the Open view when the host can delete", async () => {
      await openVersion3(fakeVersioningHost({ canDelete: true }));

      expect(within(openBar()).getByRole("button", { name: "Restore" })).toBeInTheDocument();
      expect(within(openBar()).getByRole("button", { name: "Delete" })).toBeInTheDocument();
    });

    it("offers Delete in the compare bar when the host can delete", async () => {
      await compareVersion3(fakeVersioningHost({ canDelete: true }));

      expect(within(compareBar()).getByRole("button", { name: "Delete" })).toBeInTheDocument();
    });

    it("offers no Delete in either bar when canDelete is false (writer)", async () => {
      await openVersion3(fakeVersioningHost({ canDelete: false }));
      expect(within(openBar()).getByRole("button", { name: "Restore" })).toBeInTheDocument();
      expect(within(openBar()).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

      fireEvent.click(button("Compare"));
      await waitFor(() => expect(documentAreas()).toHaveLength(2));
      expect(
        within(compareBar()).queryByRole("button", { name: "Delete" }),
      ).not.toBeInTheDocument();
    });

    it("returns from the Open view of k to the current document after deleting k", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      await openVersion3(versioning);

      confirmDelete(openBar());

      expect(await screen.findByText("Version 3 deleted")).toBeInTheDocument();
      expect(versioning.remove).toHaveBeenCalledWith(3);
      await waitFor(() => expect(screen.queryByText(VERSION_3_BAR)).not.toBeInTheDocument());
      expect(documentAreas()).toHaveLength(1);
      expect(screen.getByRole("tab", { name: "Annotate" })).toBeInTheDocument();
    });

    it("returns from compare of k to the current document after deleting k", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      await compareVersion3(versioning);

      confirmDelete(compareBar());

      expect(await screen.findByText("Version 3 deleted")).toBeInTheDocument();
      await waitFor(() => expect(documentAreas()).toHaveLength(1));
      expect(queryButton("Exit compare")).not.toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Annotate" })).toBeInTheDocument();
    });

    it("stays in the Open view with an error toast when the host fails", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      versioning.remove.mockRejectedValueOnce(new Error("not writable"));
      await openVersion3(versioning);

      confirmDelete(openBar());

      expect(await screen.findByRole("alert")).toHaveTextContent("Version 3 could not be deleted");
      expect(screen.getByText(VERSION_3_BAR)).toBeInTheDocument();
    });
  });

  describe("Sync scrolling (spec-sync-scroll SS1–SS4, source a)", () => {
    const SYNC = "Sync scrolling";

    /** Compare of version 3 with `versionPages` pages (left) against the 2-page current (right). */
    async function startCompare(versionPages = 2) {
      const versioning = fakeVersioningHost({
        content: await versionContent({ bytes: await makePdf(versionPages) }),
      });
      const viewer = await openPdf(versioning);
      await versionAction(3, "Compare");
      await waitFor(() => expect(documentAreas()).toHaveLength(2));
      const [left, right] = documentAreas();
      return { viewer, left, right };
    }

    const next = (area: HTMLElement) =>
      fireEvent.click(within(area).getByRole("button", { name: "Next page" }));
    const previous = (area: HTMLElement) =>
      fireEvent.click(within(area).getByRole("button", { name: "Previous page" }));

    async function toggleSync() {
      fireEvent.click(button(SYNC));
      await flush();
    }

    it("shows the toggle in compare, not pressed at start", async () => {
      await startCompare();

      expect(button(SYNC)).toHaveAttribute("aria-pressed", "false");
      expect(button("Exit compare").parentElement).toContainElement(button(SYNC));
    });

    it("is not shown outside compare (current view, Open view)", async () => {
      await openPdf();
      expect(queryButton(SYNC)).not.toBeInTheDocument();

      await versionAction(3, "Open");
      await screen.findByText(VERSION_3_BAR);
      expect(queryButton(SYNC)).not.toBeInTheDocument();
    });

    it("is pressed after switching it on", async () => {
      await startCompare();

      await toggleSync();

      expect(button(SYNC)).toHaveAttribute("aria-pressed", "true");
    });

    it("moves the right pane to the left pane's page when the left pane pages", async () => {
      const { left, right } = await startCompare();
      await toggleSync();

      next(left);
      await flush();

      expect(pageValue(left)).toBe("2");
      expect(pageValue(right)).toBe("2");
    });

    it("moves the left pane to the right pane's page when the right pane pages", async () => {
      const { left, right } = await startCompare();
      await toggleSync();

      next(right);
      await flush();
      expect(pageValue(right)).toBe("2");
      expect(pageValue(left)).toBe("2");

      previous(right);
      await flush(100);
      // Stable: the follower does not mirror back and fight the leader.
      expect(pageValue(right)).toBe("1");
      expect(pageValue(left)).toBe("1");
    });

    it("keeps a follower with fewer pages at its last page", async () => {
      const { left, right } = await startCompare(3);
      await toggleSync();

      next(left);
      next(left);
      await flush(100);

      expect(pageValue(left)).toBe("3");
      expect(pageValue(right)).toBe("2");
    });

    it("aligns the right pane to the left pane once when switched on", async () => {
      const { left, right } = await startCompare();
      next(left);
      await flush();
      expect(pageValue(right)).toBe("1");

      await toggleSync();

      expect(pageValue(right)).toBe("2");
      expect(pageValue(left)).toBe("2");
    });

    it("pages independently again after switching it off", async () => {
      const { left, right } = await startCompare();
      await toggleSync();
      await toggleSync();
      expect(button(SYNC)).toHaveAttribute("aria-pressed", "false");

      next(left);
      await flush();

      expect(pageValue(left)).toBe("2");
      expect(pageValue(right)).toBe("1");
    });

    it("is off again after Exit compare and a new compare", async () => {
      await startCompare();
      await toggleSync();

      fireEvent.click(button("Exit compare"));
      await flush();
      await versionAction(3, "Compare");
      await waitFor(() => expect(documentAreas()).toHaveLength(2));
      const [left, right] = documentAreas();

      expect(button(SYNC)).toHaveAttribute("aria-pressed", "false");
      next(left);
      await flush();
      expect(pageValue(right)).toBe("1");
    });

    it("is off again after the < 1024 px fallback and Compare from the Open view", async () => {
      await startCompare();
      await toggleSync();

      await setViewerWidth(1000);
      await waitFor(() => expect(documentAreas()).toHaveLength(1));
      await setViewerWidth(1280);
      fireEvent.click(button("Compare"));
      await waitFor(() => expect(documentAreas()).toHaveLength(2));
      const [left, right] = documentAreas();

      expect(button(SYNC)).toHaveAttribute("aria-pressed", "false");
      next(left);
      await flush();
      expect(pageValue(right)).toBe("1");
    });

    it("is off again after Back to current and a new compare", async () => {
      await startCompare();
      await toggleSync();

      await setViewerWidth(1000);
      await waitFor(() => expect(documentAreas()).toHaveLength(1));
      fireEvent.click(button("Back to current"));
      await flush();
      await setViewerWidth(1280);
      await versionAction(3, "Compare");
      await waitFor(() => expect(documentAreas()).toHaveLength(2));

      expect(button(SYNC)).toHaveAttribute("aria-pressed", "false");
    });
  });
});
