/**
 * spec-close-language (rev cc70742747d5) CL1-CL4, C3, viewer side:
 * - CL1 Settings field "When closing with unsaved changes" (Ask always / Save automatically), shown only with
 *   `saveOnClose` (also with `allowSave` false), hidden without it.
 * - CL2 with `saveOnClose`, `closeAction` "ask", a writable session (readOnly prop false, host XFDF clean) and
 *   unsaved changes, the close button and Escape ask "Save changes to <file>?" [Save] [Don't save] [Cancel] +
 *   "Remember my decision". Save -> onClose() (Remember stores "save" before the save starts); Don't save ->
 *   onDiscard(), never onClose, nothing stored; Cancel / Escape -> viewer open, nothing stored, no callback.
 *   During Open/Compare Escape returns to the current document (C5: no close button there, none added).
 * - C3 "unsaved changes" = isChangedSinceOpen() || (structuralSave && hasStructuralChanges()).
 * - CL3 burger item "Close without saving…" with confirm "Discard your changes to <file>?" [Discard] [Cancel].
 * - CL4 onClose() and onDiscard() get no arguments; without onDiscard nothing new is offered.
 * Assumed (no exact text in the spec for the menu item ellipsis and the apostrophe): matched loosely.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSquare } from "../../../tests/fixtures/factories";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { addAnnotations, deletePages } from "../../lib/model/mutations";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../../lib/storage/settings";
import {
  flush,
  makePdf,
  openMainMenu,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import {
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  setViewerWidth,
  versionItem,
} from "../../test/versioning";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

installViewerWidth();

const FILE_NAME = "Report.pdf";
const SAVE_QUESTION = `Save changes to ${FILE_NAME}?`;
const DISCARD_QUESTION = `Discard your changes to ${FILE_NAME}?`;
const DONT_SAVE = /^don['’]t save$/i;
const CLOSE_WITHOUT_SAVING = /^close without saving(…|\.\.\.)?$/i;
const SETTING_LABEL = "When closing with unsaved changes";

type CloseProps = NinoxDocumentViewerProps & {
  saveOnClose?: boolean;
  onDiscard?: () => void;
};

interface Setup {
  viewer: RenderedViewer;
  storage: KeyValueStore;
  onClose: ReturnType<typeof vi.fn>;
  onDiscard: ReturnType<typeof vi.fn>;
  props: CloseProps;
}

/**
 * Opens a 2-page PDF with `saveOnClose`, `onClose` and `onDiscard`; `closeAction` seeds the stored setting.
 * Pass `undefined` explicitly in `props` to drop one of the defaults.
 */
async function open(props: Partial<CloseProps> = {}, closeAction?: string): Promise<Setup> {
  const storage = createMemoryStore();
  if (closeAction) await storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, closeAction });
  const onClose = vi.fn();
  const onDiscard = vi.fn();
  const all: CloseProps = {
    file: { bytes: await makePdf(2), name: FILE_NAME },
    storage,
    saveOnClose: true,
    onClose,
    onDiscard,
    ...props,
  };
  const viewer = await renderViewer(all as NinoxDocumentViewerProps);
  await flush();
  return { viewer, storage, onClose, onDiscard, props: all };
}

/** An annotation edit: `isChangedSinceOpen()` becomes true. */
function edit(viewer: RenderedViewer) {
  act(() =>
    viewer.store
      .getState()
      .commit((d) =>
        addAnnotations(d, [makeSquare({ pageId: d.pages[0].id, rect: [50, 50, 300, 300] })]),
      ),
  );
  expect(viewer.handle.isChangedSinceOpen(), "precondition: edited").toBe(true);
}

const closeButton = () => screen.getAllByRole("button", { name: "Close" })[0]!;

async function clickClose() {
  fireEvent.click(closeButton());
  await flush();
}

const openDialogs = () => [...document.querySelectorAll<HTMLElement>("dialog[open]")];

/** The open dialog whose text contains `text`. */
function dialogWith(text: string): HTMLElement {
  const dialog = openDialogs().find((d) => d.textContent?.includes(text));
  if (!dialog) throw new Error(`No open dialog with "${text}"`);
  return dialog;
}

const noAskDialog = () =>
  expect(openDialogs().some((d) => d.textContent?.includes(SAVE_QUESTION))).toBe(false);

/** Escape as a browser delivers it to an open modal `<dialog>`: keydown, then `cancel`. */
function escapeInDialog(dialog: HTMLElement) {
  fireEvent.keyDown(dialog, { key: "Escape" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
}

async function storedCloseAction(storage: KeyValueStore): Promise<unknown> {
  const stored = (await storage.get(SETTINGS_KEY)) as Record<string, unknown> | undefined;
  return stored?.closeAction;
}

const closeActionInStore = (viewer: RenderedViewer) =>
  (viewer.store.getState().settings as unknown as Record<string, unknown>).closeAction;

function expectClosedWithoutAsking({ onClose, onDiscard }: Setup) {
  noAskDialog();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledWith();
  expect(onDiscard).not.toHaveBeenCalled();
}

function expectStillOpen(setup: Setup) {
  expect(setup.onClose).not.toHaveBeenCalled();
  expect(setup.onDiscard).not.toHaveBeenCalled();
  expect(setup.viewer.store.getState().status).toBe("ready");
  expect(closeButton()).toBeInTheDocument();
}

async function openSettings(): Promise<HTMLElement> {
  fireEvent.click(screen.getAllByRole("button", { name: "Main menu" })[0]!);
  fireEvent.click(screen.getByRole("menuitem", { name: /settings/i }));
  await flush();
  return openDialogs().at(-1)!;
}

function choose(dialog: HTMLElement, label: string, option: string) {
  const group = within(dialog).queryByRole("radiogroup", { name: label });
  if (group) {
    fireEvent.click(within(group).getByRole("radio", { name: option }));
    return;
  }
  const select = within(dialog).getByRole("combobox", { name: label }) as HTMLSelectElement;
  const value = [...select.options].find((o) => o.textContent?.trim() === option)!.value;
  fireEvent.change(select, { target: { value } });
}

function closeWithoutSavingItem(): HTMLElement | undefined {
  openMainMenu();
  return screen
    .queryAllByRole("menuitem")
    .find((el) => CLOSE_WITHOUT_SAVING.test(el.textContent?.trim() ?? ""));
}

const isDisabled = (el: HTMLElement) =>
  (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";

afterEach(() => vi.restoreAllMocks());

describe("NinoxDocumentViewer close without saving (spec CL)", { timeout: 30000 }, () => {
  describe("CL1 Settings field", () => {
    it("shows 'When closing with unsaved changes' with Ask always (default) and Save automatically and stores the pick", async () => {
      const { viewer, storage } = await open();
      const dialog = await openSettings();

      expect(dialog).toHaveTextContent(SETTING_LABEL);
      expect(within(dialog).getByText("Ask always")).toBeInTheDocument();
      expect(within(dialog).getByText("Save automatically")).toBeInTheDocument();
      choose(dialog, SETTING_LABEL, "Save automatically");
      await flush(400); // settings are written 300 ms after the last change

      expect(closeActionInStore(viewer)).toBe("save");
      expect(await storedCloseAction(storage)).toBe("save");
    });

    it("is shown with saveOnClose also when allowSave is false (the apps)", async () => {
      await open({ allowSave: false });

      expect(await openSettings()).toHaveTextContent(SETTING_LABEL);
    });

    it("is hidden without saveOnClose (standalone viewer)", async () => {
      await open({ saveOnClose: undefined });

      expect(await openSettings()).not.toHaveTextContent(SETTING_LABEL);
    });
  });

  describe("CL2 asking on close", () => {
    it("the close button with changes shows 'Save changes to <file>?' with Save, Don't save, Cancel and Remember", async () => {
      const setup = await open();
      edit(setup.viewer);

      await clickClose();

      const dialog = dialogWith(SAVE_QUESTION);
      expect(within(dialog).getByRole("button", { name: "Save" })).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: DONT_SAVE })).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(
        within(dialog).getByRole("checkbox", { name: "Remember my decision" }),
      ).not.toBeChecked();
      expectStillOpen(setup);
    });

    it("Escape in the normal view with changes shows the dialog instead of closing", async () => {
      const setup = await open();
      edit(setup.viewer);

      press("Escape");
      await flush();

      expect(dialogWith(SAVE_QUESTION)).toBeInTheDocument();
      expectStillOpen(setup);
    });

    it("Save calls onClose() once without arguments and stores nothing without Remember", async () => {
      const setup = await open();
      edit(setup.viewer);
      await clickClose();

      fireEvent.click(within(dialogWith(SAVE_QUESTION)).getByRole("button", { name: "Save" }));
      await flush();

      expect(setup.onClose).toHaveBeenCalledTimes(1);
      expect(setup.onClose).toHaveBeenCalledWith();
      expect(setup.onDiscard).not.toHaveBeenCalled();
      expect(closeActionInStore(setup.viewer)).toBe("ask");
      expect((await storedCloseAction(setup.storage)) ?? "ask").toBe("ask");
    });

    it("Remember + Save stores closeAction 'save' before the save starts and keeps it when the save fails", async () => {
      const setup = await open();
      let atSaveStart: unknown;
      setup.onClose.mockImplementation(() => {
        atSaveStart = closeActionInStore(setup.viewer);
        // The host save fails: the host shows its failure dialog and the viewer stays mounted.
      });
      edit(setup.viewer);
      await clickClose();
      const dialog = dialogWith(SAVE_QUESTION);

      fireEvent.click(within(dialog).getByRole("checkbox", { name: "Remember my decision" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
      await flush(400); // settings are written 300 ms after the last change

      expect(setup.onClose).toHaveBeenCalledTimes(1);
      expect(atSaveStart).toBe("save");
      expect(closeActionInStore(setup.viewer)).toBe("save");
      expect(await storedCloseAction(setup.storage)).toBe("save");
    });

    it("after Remember + Save the next close saves without asking", async () => {
      const setup = await open();
      edit(setup.viewer);
      await clickClose();
      const dialog = dialogWith(SAVE_QUESTION);
      fireEvent.click(within(dialog).getByRole("checkbox", { name: "Remember my decision" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
      await flush(400); // settings are written 300 ms after the last change
      setup.onClose.mockClear();

      await clickClose();

      expectClosedWithoutAsking(setup);
    });

    it("Don't save calls onDiscard() once without arguments and never onClose", async () => {
      const setup = await open();
      edit(setup.viewer);
      await clickClose();

      fireEvent.click(within(dialogWith(SAVE_QUESTION)).getByRole("button", { name: DONT_SAVE }));
      await flush();

      expect(setup.onDiscard).toHaveBeenCalledTimes(1);
      expect(setup.onDiscard).toHaveBeenCalledWith();
      expect(setup.onClose).not.toHaveBeenCalled();
    });

    it("Remember + Don't save stores nothing (G2)", async () => {
      const setup = await open();
      edit(setup.viewer);
      await clickClose();
      const dialog = dialogWith(SAVE_QUESTION);

      fireEvent.click(within(dialog).getByRole("checkbox", { name: "Remember my decision" }));
      fireEvent.click(within(dialog).getByRole("button", { name: DONT_SAVE }));
      await flush(400); // settings are written 300 ms after the last change

      expect(setup.onDiscard).toHaveBeenCalledTimes(1);
      expect(setup.onClose).not.toHaveBeenCalled();
      expect(closeActionInStore(setup.viewer)).toBe("ask");
      expect((await storedCloseAction(setup.storage)) ?? "ask").toBe("ask");
    });

    it("Cancel (with Remember ticked) keeps the viewer open, stores nothing, calls no callback and asks again next time", async () => {
      const setup = await open();
      edit(setup.viewer);
      await clickClose();
      const dialog = dialogWith(SAVE_QUESTION);

      fireEvent.click(within(dialog).getByRole("checkbox", { name: "Remember my decision" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await flush(400); // settings are written 300 ms after the last change

      noAskDialog();
      expectStillOpen(setup);
      expect(closeActionInStore(setup.viewer)).toBe("ask");
      expect((await storedCloseAction(setup.storage)) ?? "ask").toBe("ask");
      expect(setup.viewer.handle.isChangedSinceOpen()).toBe(true);

      await clickClose();

      expect(dialogWith(SAVE_QUESTION)).toBeInTheDocument();
    });

    it("Escape on the dialog keeps the viewer open, stores nothing and never reaches onClose", async () => {
      const setup = await open();
      edit(setup.viewer);
      await clickClose();
      const dialog = dialogWith(SAVE_QUESTION);
      fireEvent.click(within(dialog).getByRole("checkbox", { name: "Remember my decision" }));

      escapeInDialog(dialog);
      await flush(400); // settings are written 300 ms after the last change

      noAskDialog();
      expectStillOpen(setup);
      expect((await storedCloseAction(setup.storage)) ?? "ask").toBe("ask");
    });

    it("C3: a structural edit with structuralSave counts as a change", async () => {
      const setup = await open({ structuralSave: true });
      act(() => setup.viewer.store.getState().commit((d) => deletePages(d, [d.pages[1].id])));
      expect(setup.viewer.handle.hasStructuralChanges(), "precondition").toBe(true);

      await clickClose();

      expect(dialogWith(SAVE_QUESTION)).toBeInTheDocument();
      expectStillOpen(setup);
    });

    describe("no dialog (close as today)", () => {
      it("without unsaved changes", async () => {
        const setup = await open();

        await clickClose();

        expectClosedWithoutAsking(setup);
      });

      it("C3: only a structural edit while structuralSave is false", async () => {
        const setup = await open({ structuralSave: false });
        act(() => setup.viewer.store.getState().commit((d) => deletePages(d, [d.pages[1].id])));

        await clickClose();

        expectClosedWithoutAsking(setup);
      });

      it("when the readOnly prop is set (edits made before it was set)", async () => {
        const setup = await open();
        edit(setup.viewer);
        await setup.viewer.rerender({ ...setup.props, readOnly: true } as NinoxDocumentViewerProps);
        expect(setup.viewer.handle.isChangedSinceOpen(), "precondition: edits kept").toBe(true);

        await clickClose();

        expectClosedWithoutAsking(setup);
      });

      it("when the host XFDF did not import cleanly (hostXfdfImported() false)", async () => {
        const unclean = xfdfDocument(
          '<square page="0" rect="100,100,200,200" color="#FF0000" name="stored" title="Stored" />',
        )
          .replace(/<xfdf\b/, "<notxfdf")
          .replace(/<\/xfdf>/, "</notxfdf>");
        const setup = await open({ xfdf: unclean });
        expect(setup.viewer.handle.hostXfdfImported(), "precondition").toBe(false);
        edit(setup.viewer);

        await clickClose();

        expectClosedWithoutAsking(setup);
      });

      it("when closeAction is 'save'", async () => {
        const setup = await open({}, "save");
        edit(setup.viewer);

        await clickClose();

        expectClosedWithoutAsking(setup);
      });

      it("without saveOnClose", async () => {
        const setup = await open({ saveOnClose: undefined });
        edit(setup.viewer);

        await clickClose();

        expectClosedWithoutAsking(setup);
      });

      it("without onDiscard", async () => {
        const setup = await open({ onDiscard: undefined });
        edit(setup.viewer);

        await clickClose();

        expectClosedWithoutAsking(setup);
      });

      it("Escape without changes closes", async () => {
        const setup = await open();

        press("Escape");
        await flush();

        expectClosedWithoutAsking(setup);
      });
    });

    describe("during Open / Compare of a version", () => {
      beforeEach(async () => {
        await setViewerWidth(1280);
      });

      async function versionAction(n: number, action: "Open" | "Compare") {
        const panel = await openVersionsTab();
        const row = await waitFor(() => versionItem(panel, n));
        fireEvent.click(within(row).getByRole("button", { name: action }));
        await flush(100);
      }

      it("Escape returns to the current document without asking or closing", async () => {
        const setup = await open({ versioning: fakeVersioningHost() });
        edit(setup.viewer);
        await versionAction(3, "Open");

        fireEvent.keyDown(document.body, { key: "Escape" });
        await flush();

        expect(setup.viewer.store.getState().versionView).toBeNull();
        noAskDialog();
        expect(setup.onClose).not.toHaveBeenCalled();
        expect(setup.onDiscard).not.toHaveBeenCalled();
      });
    });
  });

  describe("CL3 'Close without saving…'", () => {
    it("is shown but disabled without unsaved changes", async () => {
      await open();

      const item = closeWithoutSavingItem();

      expect(item).toBeDefined();
      expect(isDisabled(item!)).toBe(true);
    });

    it("is enabled with unsaved changes, also with closeAction 'save' (G3)", async () => {
      const setup = await open({}, "save");
      edit(setup.viewer);

      const item = closeWithoutSavingItem();

      expect(item).toBeDefined();
      expect(isDisabled(item!)).toBe(false);
    });

    it("asks 'Discard your changes to <file>?'; Discard calls onDiscard() and never onClose", async () => {
      const setup = await open();
      edit(setup.viewer);
      fireEvent.click(closeWithoutSavingItem()!);
      await flush();
      const dialog = dialogWith(DISCARD_QUESTION);
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(setup.onDiscard).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
      await flush();

      expect(setup.onDiscard).toHaveBeenCalledTimes(1);
      expect(setup.onDiscard).toHaveBeenCalledWith();
      expect(setup.onClose).not.toHaveBeenCalled();
    });

    it("Cancel keeps the viewer open and calls no callback", async () => {
      const setup = await open();
      edit(setup.viewer);
      fireEvent.click(closeWithoutSavingItem()!);
      await flush();

      fireEvent.click(within(dialogWith(DISCARD_QUESTION)).getByRole("button", { name: "Cancel" }));
      await flush();

      expect(openDialogs().some((d) => d.textContent?.includes(DISCARD_QUESTION))).toBe(false);
      expectStillOpen(setup);
    });

    it("is disabled when the readOnly prop is set", async () => {
      const setup = await open();
      edit(setup.viewer);
      await setup.viewer.rerender({ ...setup.props, readOnly: true } as NinoxDocumentViewerProps);

      const item = closeWithoutSavingItem();

      expect(item).toBeDefined();
      expect(isDisabled(item!)).toBe(true);
    });

    it("is disabled when the host XFDF did not import cleanly", async () => {
      const unclean = xfdfDocument(
        '<square page="0" rect="100,100,200,200" color="#FF0000" name="stored" title="Stored" />',
      )
        .replace(/<xfdf\b/, "<notxfdf")
        .replace(/<\/xfdf>/, "</notxfdf>");
      const setup = await open({ xfdf: unclean });
      edit(setup.viewer);

      const item = closeWithoutSavingItem();

      expect(item).toBeDefined();
      expect(isDisabled(item!)).toBe(true);
    });

    it("is absent without saveOnClose", async () => {
      const setup = await open({ saveOnClose: undefined });
      edit(setup.viewer);

      expect(closeWithoutSavingItem()).toBeUndefined();
    });

    it("is absent without onDiscard", async () => {
      const setup = await open({ onDiscard: undefined });
      edit(setup.viewer);

      expect(closeWithoutSavingItem()).toBeUndefined();
    });
  });

  describe("CL4 host callbacks get no event objects", () => {
    it("the close button calls onClose() without arguments", async () => {
      const setup = await open({ saveOnClose: undefined });

      await clickClose();

      expect(setup.onClose).toHaveBeenCalledTimes(1);
      expect(setup.onClose.mock.calls[0]).toEqual([]);
    });
  });
});
