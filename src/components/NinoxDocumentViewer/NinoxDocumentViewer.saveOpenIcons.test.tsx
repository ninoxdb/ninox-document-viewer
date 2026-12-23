/**
 * spec-save-open-icons SO1–SO4 (viewer): host props `onSave` (save pending changes without closing) and
 * `openAction` ({ label, onSelect }). Save is an icon in the top row's left group (ribbon head, title bar, text
 * toolbar) and a main-menu item; disabled while nothing is unsaved (`selectDirty`), hidden for read-only viewers
 * (`s.readOnly`), unclean or pending host XFDF imports (`s.hostXfdfClean`) and without a host save. Ctrl+S never opens
 * Save as / Export while that Save is shown; Ctrl+Shift+S always does. Open is an icon directly before Full screen.
 */
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildDxf } from "../../../tests/fixtures/dxf";
import { loadSampleDocx, makePngBytes } from "../../../tests/fixtures/docx/factories";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import {
  addCommentViaUi,
  flush,
  makePdf,
  openMainMenu,
  press,
  renderViewer,
} from "../../test/renderViewer";
import {
  currentOnly,
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  sampleVersions,
} from "../../test/versioning";
import { versionEntries } from "../../state/versions";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

installViewerWidth();

type Props = NinoxDocumentViewerProps & {
  onSave?: () => Promise<void>;
  openAction?: { label: string; onSelect: () => void };
};

const NO_CHANGES = "No unsaved changes";
const SAVE_AS = "Export";
const LEFT_TOGGLE = "Toggle left panel";
const FULLSCREEN = "Full screen";
const utf8 = (text: string) => new TextEncoder().encode(text);

async function renderPdf(props: Props = {}) {
  return renderViewer({
    file: { bytes: await makePdf(), name: "doc.pdf" },
    ...props,
  } as NinoxDocumentViewerProps);
}

const withSave = (props: Props = {}) => {
  const onSave = vi.fn(async () => undefined);
  return { onSave, props: { onSave, ...props } };
};

/** The one host Save button; the Comments panel's name form has its own "Save" (#120). */
const saveIcon = () => {
  const icons = screen
    .queryAllByRole("button", { name: "Save" })
    .filter((el) => !el.closest(".ndv-name-form"));
  expect(icons.length).toBeLessThanOrEqual(1);
  return icons[0] ?? null;
};
const ribbonHead = () => document.querySelector<HTMLElement>(".ndv-ribbon-head")!;
const exportDialogOpen = (viewer: Awaited<ReturnType<typeof renderPdf>>) =>
  viewer.store.getState().dialog === "export" || document.querySelector("dialog[open]") !== null;

/** The main-menu entry whose label is exactly `label` (entries carry a shortcut in a <kbd>). */
function menuEntry(label: string): HTMLElement | undefined {
  return screen
    .queryAllByRole("menuitem")
    .find((el) => el.querySelector("span")?.textContent?.trim() === label);
}

/** Adds a comment and leaves its text box, so keys reach the viewer as from the page. */
async function edit() {
  await addCommentViaUi();
  act(() => (document.activeElement as HTMLElement | null)?.blur());
  await flush();
}

const kbd = (el: HTMLElement | undefined) => el?.querySelector("kbd")?.textContent?.trim();

/** Types into the text editor as a user would. */
async function append(text: string) {
  const view = EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!)!;
  await act(async () => {
    view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
  });
  await flush();
}

async function openText(props: Props = {}) {
  const onSaveText = vi.fn(async (_bytes: Uint8Array) => undefined);
  const viewer = await renderViewer({
    file: { bytes: utf8("x\n"), name: "notes.txt" },
    onSaveText,
    ...props,
  } as NinoxDocumentViewerProps);
  await vi.waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
  await flush();
  return { ...viewer, onSaveText };
}

describe("NinoxDocumentViewer Save and Open icons (SO1–SO4)", { timeout: 30000 }, () => {
  describe("SO1 Save icon (PDF and image)", () => {
    it("is in the ribbon head's left group after the left-panel toggle, Ctrl+S, disabled while clean", async () => {
      const { props } = withSave();
      await renderPdf(props);

      const save = saveIcon();
      expect(save).not.toBeNull();
      const toggle = within(ribbonHead()).getByRole("button", { name: LEFT_TOGGLE });
      expect(save!.parentElement).toBe(toggle.parentElement);
      expect(toggle.compareDocumentPosition(save!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(save!.getAttribute("data-tooltip-shortcut")).toBe("Ctrl+S");
      expect(save).toBeDisabled();
      expect(save!.getAttribute("data-tooltip")).toBe(NO_CHANGES);
    });

    it("is enabled with changes and a click calls onSave once", async () => {
      const { onSave, props } = withSave();
      await renderPdf(props);

      await edit();
      expect(saveIcon()).toBeEnabled();
      fireEvent.click(saveIcon()!);
      await flush();

      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it("follows the store: disabled → edit → enabled → markSaved() → disabled, without a rerender", async () => {
      const { props } = withSave();
      const viewer = await renderPdf(props);
      expect(saveIcon()).toBeDisabled();

      await edit();
      expect(saveIcon()).toBeEnabled();

      act(() => viewer.handle.markSaved());
      expect(saveIcon()).toBeDisabled();
    });

    it("is shown for an image", async () => {
      const { props } = withSave();
      await renderViewer({
        file: { bytes: makePngBytes(), name: "photo.png" },
        ...props,
      } as NinoxDocumentViewerProps);

      expect(saveIcon()).not.toBeNull();
    });

    it("adds a main-menu item Save (Ctrl+S) above Save as / Export, disabled while clean", async () => {
      const { onSave, props } = withSave();
      await renderPdf(props);

      openMainMenu();
      const save = menuEntry("Save");
      const saveAs = menuEntry(SAVE_AS);
      expect(save).toBeDefined();
      expect(kbd(save)).toBe("Ctrl+S");
      expect(
        save!.compareDocumentPosition(saveAs!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(save).toBeDisabled();
      expect(save!.getAttribute("data-tooltip")).toBe(NO_CHANGES);
      fireEvent.keyDown(document.body, { key: "Escape" });
      await flush();

      await edit();
      openMainMenu();
      fireEvent.click(menuEntry("Save")!);
      await flush();
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it("is in the title bar's start group after the left-panel toggle when titleBar is true", async () => {
      const { props } = withSave({ titleBar: true });
      await renderPdf(props);

      const topBarStart = document.querySelector<HTMLElement>(".ndv-topbar-start")!;
      const save = within(topBarStart).getByRole("button", { name: "Save" });
      const toggle = within(topBarStart).getByRole("button", { name: LEFT_TOGGLE });
      expect(toggle.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it.each([
      ["with onSave", {}, "Ctrl+Shift+S"],
      ["without onSave", { onSave: undefined }, "Ctrl+S"],
    ])("title bar: the primary button reads Export (%s)", async (_case, extra, shortcut) => {
      const { props } = withSave({ titleBar: true, ...(extra as Props) });
      await renderPdf(props);

      const primary = document.querySelector<HTMLElement>(".ndv-topbar .ndv-btn-primary")!;
      expect(primary.textContent?.trim()).toBe(SAVE_AS);
      expect(primary.getAttribute("data-tooltip-shortcut")).toBe(shortcut);
    });

    it.each([
      ["a read-only viewer", { readOnly: true }],
      ["no onSave", { onSave: undefined }],
    ])("shows no Save icon or menu item for %s", async (_case, extra) => {
      const { props } = withSave(extra as Props);
      await renderPdf(props);

      expect(saveIcon()).toBeNull();
      openMainMenu();
      expect(menuEntry("Save")).toBeUndefined();
    });

    it("disappears while the store is read-only (archived version opened / compare)", async () => {
      const { props } = withSave();
      const viewer = await renderPdf(props);
      expect(saveIcon()).not.toBeNull();

      act(() => viewer.store.setState({ readOnly: true }));

      expect(saveIcon()).toBeNull();
    });

    it("is not visible while an archived version is opened", async () => {
      const { props } = withSave({ versioning: fakeVersioningHost() });
      const viewer = await renderPdf(props);

      await act(async () => viewer.store.setState({ versionView: { n: 3, compare: false } }));
      await flush(100);

      expect(saveIcon()).toBeNull();
    });

    it.each([
      ["false (unclean import)", false],
      ["null (import pending)", null],
    ])("is hidden while hostXfdfClean is %s", async (_case, value) => {
      const { props } = withSave();
      const viewer = await renderPdf(props);
      expect(saveIcon()).not.toBeNull();

      act(() => viewer.store.setState({ hostXfdfClean: value }));

      expect(saveIcon()).toBeNull();
    });

    it("is hidden after a host XFDF that did not import cleanly", async () => {
      const { props } = withSave({
        xfdf: xfdfDocument('<square page="0" rect="1,1,2,2" name="sq" />')
          .replace(/<xfdf\b/, "<notxfdf")
          .replace(/<\/xfdf>/, "</notxfdf>"),
      });
      await renderPdf(props);

      expect(saveIcon()).toBeNull();
    });
  });

  describe("SO1 Save icon in text mode (L3)", () => {
    it("a text-only host (onSaveText, no onSave) gets the icon first in the toolbar group, before Versions", async () => {
      await openText({ versioning: fakeVersioningHost() });

      const save = saveIcon();
      expect(save).not.toBeNull();
      expect(save!.closest(".ndv-docx-bar")).not.toBeNull();
      expect(save!.nextElementSibling).toBe(
        screen.getByRole("button", { name: "Toggle right panel" }),
      );
    });

    it("is disabled while the text is unchanged, and saves through onSaveText after an edit", async () => {
      const { onSaveText } = await openText();
      expect(saveIcon()).toBeDisabled();

      await append("y");
      expect(saveIcon()).toBeEnabled();
      fireEvent.click(saveIcon()!);
      await flush(50);

      expect(onSaveText).toHaveBeenCalledTimes(1);
      expect(saveIcon()).toBeDisabled();
    });

    it("is absent for a read-only text viewer", async () => {
      await openText({ readOnly: true });

      expect(saveIcon()).toBeNull();
    });
  });

  describe("SO2 keyboard and shortcut labels", () => {
    it.each([{ ctrlKey: true }, { metaKey: true }])(
      "%o+S on a clean document with Save shown opens no export dialog and saves nothing",
      async (mod) => {
        const { onSave, props } = withSave();
        const viewer = await renderPdf(props);

        press("s", mod);
        await flush();

        expect(exportDialogOpen(viewer)).toBe(false);
        expect(onSave).not.toHaveBeenCalled();
      },
    );

    it("Ctrl+S with changes calls onSave once and opens no export dialog", async () => {
      const { onSave, props } = withSave();
      const viewer = await renderPdf(props);
      await edit();

      press("s", { ctrlKey: true });
      await flush();

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(exportDialogOpen(viewer)).toBe(false);
    });

    it("Ctrl+S saves from a text field too", async () => {
      const { onSave, props } = withSave();
      await renderPdf(props);
      await edit();

      fireEvent.keyDown(screen.getByRole("textbox", { name: "Page" }), { key: "s", ctrlKey: true });
      await flush();

      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it("Ctrl+S saves (no export) when the host offers no export (apps: allowSave false)", async () => {
      const { onSave, props } = withSave({ allowSave: false });
      const viewer = await renderPdf(props);
      await edit();

      press("s", { ctrlKey: true });
      await flush();

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(exportDialogOpen(viewer)).toBe(false);
    });

    it.each([
      ["with onSave, clean", true, false],
      ["with onSave, changed", true, true],
      ["without onSave", false, false],
    ])("Ctrl+Shift+S opens Save as / Export (%s)", async (_case, hasSave, changed) => {
      const { onSave, props } = withSave(hasSave ? {} : { onSave: undefined });
      const viewer = await renderPdf(props);
      if (changed) await edit();

      press("S", { ctrlKey: true, shiftKey: true });
      await flush();

      expect(viewer.store.getState().dialog).toBe("export");
      expect(onSave).not.toHaveBeenCalled();
    });

    it("Ctrl+Shift+S opens Save as / Export from a text field", async () => {
      const { props } = withSave();
      const viewer = await renderPdf(props);

      fireEvent.keyDown(screen.getByRole("textbox", { name: "Page" }), {
        key: "S",
        ctrlKey: true,
        shiftKey: true,
      });
      await flush();

      expect(viewer.store.getState().dialog).toBe("export");
    });

    it("read-only viewer with onSave: Ctrl+S keeps opening Save as / Export (L2)", async () => {
      const { onSave, props } = withSave({ readOnly: true });
      const viewer = await renderPdf(props);

      press("s", { ctrlKey: true });
      await flush();

      expect(viewer.store.getState().dialog).toBe("export");
      expect(onSave).not.toHaveBeenCalled();
    });

    it("main menu: Save shows Ctrl+S and Save as / Export shows Ctrl+Shift+S", async () => {
      const { props } = withSave();
      await renderPdf(props);

      openMainMenu();

      expect(kbd(menuEntry("Save"))).toBe("Ctrl+S");
      expect(kbd(menuEntry(SAVE_AS))).toBe("Ctrl+Shift+S");
    });

    it("text mode: clean text with the Save icon, Ctrl+S opens no download and writes nothing", async () => {
      const { onSaveText, platform } = await openText();

      fireEvent.keyDown(document.querySelector(".cm-content")!, { key: "s", ctrlKey: true });
      await flush(50);

      expect(onSaveText).not.toHaveBeenCalled();
      expect(platform.saveFile).not.toHaveBeenCalled();
    });

    describe("shortcuts dialog", () => {
      async function shortcutRows(props: Props) {
        const viewer = await renderPdf(props);
        act(() => viewer.store.getState().openDialog("shortcuts"));
        const dialog = document.querySelector<HTMLElement>("dialog[open]")!;
        return within(dialog)
          .getAllByRole("row")
          .map((row) => ({
            keys: row.querySelector("kbd")?.textContent ?? "",
            label: row.querySelector("td")?.textContent ?? "",
          }));
      }

      it("lists Save with Ctrl+S and Save as / Export with Ctrl+Shift+S when a Save is available", async () => {
        const rows = await shortcutRows(withSave().props);

        expect(rows.find((r) => r.label === "Save")?.keys).toMatch(/S$/);
        expect(rows.find((r) => r.label === "Save")?.keys).not.toMatch(/Shift/);
        expect(rows.find((r) => r.label === SAVE_AS)?.keys).toMatch(/Shift \+ S/);
      });

      it("has no Save row without a host save; Save as / Export is listed with Ctrl+Shift+S", async () => {
        const rows = await shortcutRows({});

        expect(rows.find((r) => r.label === "Save")).toBeUndefined();
        expect(rows.find((r) => r.label === SAVE_AS)?.keys).toMatch(/Shift \+ S/);
      });
    });
  });

  describe("SO3 Open icon (openAction)", () => {
    const action = () => ({ label: "Open in full viewer", onSelect: vi.fn() });

    function expectBeforeFullscreen(scope: HTMLElement, label: string) {
      const open = within(scope).getByRole("button", { name: label });
      expect(open.getAttribute("data-tooltip")).toBe(label);
      expect(open.nextElementSibling).toBe(within(scope).getByRole("button", { name: FULLSCREEN }));
      return open;
    }

    it("ribbon head: directly before Full screen, named and tooltipped by label, click calls onSelect", async () => {
      const openAction = action();
      await renderPdf({ openAction, onFullscreenChange: vi.fn() });

      const open = expectBeforeFullscreen(ribbonHead(), openAction.label);
      fireEvent.click(open);

      expect(openAction.onSelect).toHaveBeenCalledTimes(1);
    });

    it("title bar: directly before Full screen", async () => {
      const openAction = action();
      await renderPdf({ openAction, onFullscreenChange: vi.fn(), titleBar: true });

      expectBeforeFullscreen(document.querySelector<HTMLElement>(".ndv-topbar")!, openAction.label);
    });

    it.each([
      ["Office (DOCX)", () => ({ bytes: loadSampleDocx(), name: "letter.docx" })],
      ["DXF", () => ({ bytes: utf8(buildDxf()), name: "Plan.dxf" })],
      ["text", () => ({ bytes: utf8("x\n"), name: "notes.txt" })],
    ])("%s toolbar: directly before Full screen", async (_case, file) => {
      const openAction = action();
      await renderViewer({
        file: file(),
        openAction,
        onFullscreenChange: vi.fn(),
      } as NinoxDocumentViewerProps);
      await vi.waitFor(() =>
        expect(screen.queryByRole("button", { name: FULLSCREEN })).not.toBeNull(),
      );

      const bar = screen.getByRole("button", { name: FULLSCREEN }).parentElement!;
      expectBeforeFullscreen(bar, openAction.label);
    });
  });

  describe("SO4 without onSave and openAction", () => {
    it("[guard] ribbon head as before: no Save, no Open icon; Ctrl+S opens Save as / Export", async () => {
      const viewer = await renderPdf({ onFullscreenChange: vi.fn() });

      const names = within(ribbonHead())
        .getAllByRole("button")
        .filter((b) => !b.closest('[role="tablist"]'))
        .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
      expect(names[0]).toBe("Main menu");
      expect(names[1]).toBe(LEFT_TOGGLE);
      expect(names).not.toContain("Save");
      // sign-record FI1: every PDF has the "Document information" button.
      expect(names.slice(-3)).toEqual(["Toggle right panel", "Document information", FULLSCREEN]);

      openMainMenu();
      expect(menuEntry("Save")).toBeUndefined();
      expect(kbd(menuEntry(SAVE_AS))).toBe("Ctrl+S");
      fireEvent.keyDown(document.body, { key: "Escape" });
      await flush();

      press("s", { ctrlKey: true });
      await flush();
      expect(viewer.store.getState().dialog).toBe("export");
    });
  });

  describe("SO5 version list after a host save", () => {
    /** A host whose list gains an archived version once the save ran (the host versions on save). */
    function versioningThatGrowsOnSave() {
      const versioning = fakeVersioningHost({ entries: currentOnly() });
      const afterSave = sampleVersions();
      return {
        versioning,
        save: async () => {
          versioning.list.mockResolvedValue(afterSave);
        },
      };
    }
    const versionNumbers = (panel: HTMLElement) =>
      within(panel)
        .queryAllByRole("listitem")
        .map((li) => /Version (\d+)/.exec(li.textContent ?? "")?.[1]);

    it("PDF: onSave refreshes the Versions tab without reopening it", async () => {
      const { versioning, save } = versioningThatGrowsOnSave();
      const viewer = await renderPdf({ versioning, onSave: save });
      await openVersionsTab();

      // Adding a comment switches the right panel to Comments, so the list is read from the store.
      await edit();
      fireEvent.click(saveIcon()!);
      await flush(50);

      expect(versionEntries(viewer.store.getState().versions).map((v) => v.n)).toEqual([
        4, 3, 2, 1,
      ]);
    });

    it("text: onSaveText refreshes the Versions tab without reopening it", async () => {
      const { versioning, save } = versioningThatGrowsOnSave();
      await openText({ versioning, onSaveText: save });
      const panel = await openVersionsTab();
      expect(versionNumbers(panel)).toEqual(["1"]);

      await append("y");
      fireEvent.click(saveIcon()!);
      await flush(50);

      expect(versionNumbers(panel)).toEqual(["4", "3", "2", "1"]);
    });

    it("a failed save does not reload the list", async () => {
      const versioning = fakeVersioningHost({ entries: currentOnly() });
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await renderPdf({
        versioning,
        onSave: vi.fn(async () => Promise.reject(new Error("denied"))),
      });
      await openVersionsTab();
      const calls = versioning.list.mock.calls.length;

      await edit();
      fireEvent.click(saveIcon()!);
      await flush(50);

      expect(versioning.list).toHaveBeenCalledTimes(calls);
      log.mockRestore();
    });
  });
});
