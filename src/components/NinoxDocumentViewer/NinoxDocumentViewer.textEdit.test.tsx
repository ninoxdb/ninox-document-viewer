/**
 * spec-lock-text-diff LT12/LT13/LT17 (viewer): text/code files are editable when the viewer is not read-only and the
 * file is UTF-8 (BOM or not); UTF-16 and Windows-1252 open read-only with "This file can only be edited when it is
 * UTF-8 encoded."; a "Save" menu item and Ctrl/Cmd+S call the host's `onSaveText(bytes)` (also without `allowSave`),
 * keeping BOM and the dominant line ending; unchanged text writes nothing; "Save as / Export" stays the download;
 * the handle's `isChangedSinceOpen()` includes the text, `exportText()` returns the encoded bytes, `markSaved()`
 * resets the baseline; "Create version…" is offered for text with versioning.
 * Assumed interface: `NinoxDocumentViewerProps.onSaveText`, `NinoxDocumentViewerHandle.exportText()` (spec Interfaces).
 */
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { flush, openMainMenu, renderViewer } from "../../test/renderViewer";
import { fakeVersioningHost } from "../../test/versioning";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const NOTICE = "This file can only be edited when it is UTF-8 encoded.";
const utf8 = (text: string) => new TextEncoder().encode(text);
const BOM = [0xef, 0xbb, 0xbf];

type TextProps = NinoxDocumentViewerProps & { onSaveText?: (bytes: Uint8Array) => Promise<void> };
type TextHandle = { exportText(): Uint8Array; isChangedSinceOpen(): boolean; markSaved(): void };

async function openText(bytes: Uint8Array, props: Partial<TextProps> = {}, name = "notes.txt") {
  const onSaveText = vi.fn(async (_bytes: Uint8Array) => undefined);
  const viewer = await renderViewer({ file: { bytes, name }, onSaveText, ...props } as TextProps);
  await vi.waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
  await flush();
  return {
    ...viewer,
    onSaveText,
    handle: viewer.handle as unknown as TextHandle & typeof viewer.handle,
  };
}

const content = () => document.querySelector<HTMLElement>(".cm-content")!;
const editable = () => content().getAttribute("contenteditable") === "true";

/** Types `text` at the end of the document through CodeMirror, as a user edit would. */
async function append(text: string) {
  const view = EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!)!;
  await act(async () => {
    view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
  });
  await flush();
}

/** The main-menu item whose label starts with `label` (labels may carry a shortcut hint). */
function menuItem(label: RegExp): HTMLElement {
  const item = screen
    .queryAllByRole("menuitem")
    .find((el) => label.test(el.textContent?.trim() ?? ""));
  if (!item) throw new Error(`No menu item ${label}`);
  return item;
}

async function chooseSave() {
  openMainMenu();
  fireEvent.click(menuItem(/^Save(?! as)/));
  await flush(50);
}

const bytesOf = (mock: { mock: { calls: unknown[][] } }, call = 0) =>
  Array.from(mock.mock.calls[call][0] as Uint8Array);

describe("NinoxDocumentViewer editable text files (LT12, LT13, LT17)", { timeout: 30000 }, () => {
  describe("LT12 editable or read-only", () => {
    it.each([
      ["UTF-8", utf8("line one\nline two\n")],
      ["UTF-8 with BOM", new Uint8Array([...BOM, ...utf8("line one\n")])],
      ["ASCII", utf8("plain")],
    ])("opens %s editable for a writer, without the notice", async (_case, bytes) => {
      await openText(bytes);

      expect(editable()).toBe(true);
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });

    it.each([
      ["UTF-16 LE", new Uint8Array([0xff, 0xfe, 0x68, 0x00, 0x69, 0x00])],
      ["UTF-16 BE", new Uint8Array([0xfe, 0xff, 0x00, 0x68, 0x00, 0x69])],
      ["Windows-1252", new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x0a])],
    ])("opens %s read-only with the notice", async (_case, bytes) => {
      await openText(bytes);

      expect(editable()).toBe(false);
      expect(screen.getByText(NOTICE)).toBeInTheDocument();
    });

    it("opens read-only for a read-only viewer, without the UTF-8 notice", async () => {
      await openText(utf8("line one\n"), { readOnly: true });

      expect(editable()).toBe(false);
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });
  });

  describe("LT13 Save", () => {
    it("Save sends the edited text as UTF-8 bytes, keeping BOM and CRLF", async () => {
      const { onSaveText } = await openText(new Uint8Array([...BOM, ...utf8("a\r\nb\r\n")]));

      await append("c");
      await chooseSave();

      expect(onSaveText).toHaveBeenCalledTimes(1);
      expect(bytesOf(onSaveText)).toEqual([...BOM, ...utf8("a\r\nb\r\nc")]);
    });

    it("a file with mixed line endings is written with its dominant style", async () => {
      // One CRLF, three LF: LF dominates.
      const { onSaveText } = await openText(utf8("a\r\nb\nc\nd\n"));

      await append("e");
      await chooseSave();

      expect(bytesOf(onSaveText)).toEqual(Array.from(utf8("a\nb\nc\nd\ne")));
    });

    it("Ctrl+S saves through onSaveText", async () => {
      const { onSaveText } = await openText(utf8("x\n"));

      await append("y");
      fireEvent.keyDown(content(), { key: "s", ctrlKey: true });
      await flush(50);

      expect(onSaveText).toHaveBeenCalledTimes(1);
      expect(bytesOf(onSaveText)).toEqual(Array.from(utf8("x\ny")));
    });

    it("unchanged text writes nothing", async () => {
      const { onSaveText } = await openText(utf8("x\n"));

      await chooseSave();
      fireEvent.keyDown(content(), { key: "s", metaKey: true });
      await flush(50);

      expect(onSaveText).not.toHaveBeenCalled();
    });

    it("after a successful save the same text is not written again", async () => {
      const { onSaveText } = await openText(utf8("x\n"));

      await append("y");
      await chooseSave();
      await chooseSave();

      expect(onSaveText).toHaveBeenCalledTimes(1);
    });

    it("is offered without allowSave (apps)", async () => {
      const { onSaveText } = await openText(utf8("x\n"), { allowSave: false });

      await append("y");
      await chooseSave();

      expect(onSaveText).toHaveBeenCalledTimes(1);
    });

    it("'Save as / Export' stays a download, not a host save", async () => {
      const { onSaveText, platform } = await openText(utf8("x\n"));

      await append("y");
      openMainMenu();
      fireEvent.click(menuItem(/^Save as \/ Export/));
      await flush(50);

      expect(onSaveText).not.toHaveBeenCalled();
      expect(platform.saveFile).toHaveBeenCalled();
    });
  });

  describe("LT13 handle", () => {
    it("isChangedSinceOpen() follows the text, exportText() returns the encoded bytes, markSaved() resets", async () => {
      const { handle, onSaveText, store } = await openText(
        new Uint8Array([...BOM, ...utf8("a\r\n")]),
      );
      expect(handle.isChangedSinceOpen()).toBe(false);

      await append("b");
      // Fixture check: the edit reached the text view.
      expect(store.getState().textDirty).toBe(true);

      expect(handle.isChangedSinceOpen()).toBe(true);
      expect(Array.from(handle.exportText())).toEqual([...BOM, ...utf8("a\r\nb")]);

      await act(async () => handle.markSaved());

      expect(handle.isChangedSinceOpen()).toBe(false);
      await chooseSave();
      expect(onSaveText).not.toHaveBeenCalled();
    });
  });

  describe("LT17 Create version…", () => {
    it("is offered for text files when the host can write versions", async () => {
      await openText(utf8("x\n"), { versioning: fakeVersioningHost() });

      expect(openMainMenu().some((label) => /^create version/i.test(label))).toBe(true);
    });
  });
});
