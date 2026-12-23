/**
 * Issue #87: opening another file or leaving the page with unsaved changes asks first.
 */
import { act, cleanup, configure, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSignedPdf } from "../../../tests/fixtures/signedPdf";
import { createTranslator } from "../../lib/i18n";
import { addReply } from "../../lib/model/mutations";
import { selectDirty } from "../../state/store";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";
import {
  addCommentViaUi,
  fileOf,
  flush,
  makePdf,
  openDialog,
  press,
  renderViewer,
} from "../../test/renderViewer";

// jsdom has no canvas to draw the pages of an image export on.
vi.mock("../../lib/pdf/rasterize.browser", () => ({
  rasterizePdf: async () => [{ blob: new Blob(["png"]) }],
}));

const t = createTranslator("en-US");

function drop(file: File) {
  const root = document.querySelector<HTMLElement>(".ndv")!;
  const dataTransfer = { types: ["Files"], files: [file] };
  fireEvent.dragOver(root, { dataTransfer });
  fireEvent.drop(root, { dataTransfer });
}

async function openedViewer(edit = true, props: NinoxDocumentViewerProps = {}) {
  const viewer = await renderViewer(props);
  drop(fileOf(await makePdf(), "first.pdf", "application/pdf"));
  await waitFor(() => expect(viewer.store.getState().fileName).toBe("first.pdf"));
  await flush();
  if (edit) await addCommentViaUi();
  expect(selectDirty(viewer.store.getState())).toBe(edit);
  return viewer;
}

/** Holds back the full read of `file` until the returned function is called. */
async function holdRead(file: File) {
  const bytes = await file.arrayBuffer();
  let finish: () => void = () => undefined;
  file.arrayBuffer = () => new Promise((resolve) => (finish = () => resolve(bytes)));
  return () => finish();
}

const clickDontSave = () =>
  fireEvent.click(within(openDialog()).getByRole("button", { name: t("dontSave") }));

const unload = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("unsaved changes guard (#87)", () => {
  it("asks before a dropped file replaces a dirty document; Cancel keeps it", async () => {
    const viewer = await openedViewer();
    drop(fileOf(await makePdf(2), "second.pdf", "application/pdf"));
    await flush();
    within(openDialog()).getByText(t("closeAskTitle", { name: "first.pdf" }));
    // Enter right away must not discard the changes.
    expect(document.activeElement).toBe(
      within(openDialog()).getByRole("button", { name: t("cancel") }),
    );
    fireEvent.click(within(openDialog()).getByRole("button", { name: t("cancel") }));
    await flush();
    expect(viewer.store.getState().fileName).toBe("first.pdf");
    expect(viewer.store.getState().pendingOpen).toBeNull();
  });

  it("Don't save opens the chosen file", async () => {
    const viewer = await openedViewer();
    drop(fileOf(await makePdf(2), "second.pdf", "application/pdf"));
    await flush();
    fireEvent.click(within(openDialog()).getByRole("button", { name: t("dontSave") }));
    await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
  });

  it("names the file that will replace the document", async () => {
    await openedViewer();
    drop(fileOf(await makePdf(2), "second.pdf", "application/pdf"));
    await flush();
    within(openDialog()).getByText(t("openAskBody", { name: "second.pdf" }));
  });

  describe("Export and Save", () => {
    const dropSecond = async () => {
      drop(fileOf(await makePdf(2), "second.pdf", "application/pdf"));
      await flush();
    };
    const click = (name: string) =>
      fireEvent.click(within(openDialog()).getByRole("button", { name }));

    it("without a host save, Export opens the chosen file after the export", async () => {
      const viewer = await openedViewer();
      await dropSecond();
      expect(within(openDialog()).queryByRole("button", { name: t("save") })).toBeNull();
      click(t("export"));
      await flush();
      expect(viewer.store.getState().dialog).toBe("export");
      expect(viewer.store.getState().fileName).toBe("first.pdf");
      click(t("export"));
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
      expect(viewer.platform.saveFile).toHaveBeenCalledOnce();
      expect(viewer.store.getState().dialog).toBeNull();
    });

    it("a cancelled export keeps the document, also after a later export", async () => {
      const viewer = await openedViewer();
      await dropSecond();
      click(t("export"));
      await flush();
      click(t("cancel"));
      expect(viewer.store.getState().pendingOpen).toBeNull();
      act(() => viewer.store.getState().openDialog("export"));
      click(t("export"));
      await waitFor(() => expect(viewer.store.getState().dialog).toBeNull());
      await flush();
      expect(viewer.platform.saveFile).toHaveBeenCalledOnce();
      expect(viewer.store.getState().fileName).toBe("first.pdf");
    });

    it("with a host save, Save opens the chosen file after it", async () => {
      const saved: { markSaved?: () => void } = {};
      const onSave = vi.fn(async () => saved.markSaved?.());
      const viewer = await openedViewer(true, { onSave });
      saved.markSaved = () => viewer.handle.markSaved();
      await dropSecond();
      expect(within(openDialog()).queryByRole("button", { name: t("export") })).toBeNull();
      click(t("save"));
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
      expect(onSave).toHaveBeenCalledOnce();
    });

    it("a failed host save keeps the document and its changes", async () => {
      vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
      const onSave = vi.fn(async () => Promise.reject(new Error("offline")));
      const viewer = await openedViewer(true, { onSave });
      await dropSecond();
      click(t("save"));
      await flush();
      const state = viewer.store.getState();
      expect([state.fileName, state.dialog, state.pendingOpen]).toEqual(["first.pdf", null, null]);
      expect(selectDirty(state)).toBe(true);
    });

    it("asks again when the document is edited during the host save", async () => {
      let finishSave: () => void = () => undefined;
      const onSave = () => new Promise<void>((resolve) => (finishSave = resolve));
      const viewer = await openedViewer(true, { onSave });
      await dropSecond();
      click(t("save"));
      act(() => viewer.handle.markSaved());
      await addCommentViaUi();
      finishSave();
      await flush();
      openDialog();
      expect(viewer.store.getState().fileName).toBe("first.pdf");
    });

    /** Holds back the download of an export until the returned function is called. */
    const holdDownload = (viewer: Awaited<ReturnType<typeof openedViewer>>) => {
      let finish: () => void = () => undefined;
      viewer.platform.saveFile.mockImplementationOnce(
        () => new Promise<undefined>((resolve) => (finish = () => resolve(undefined))),
      );
      return () => finish();
    };

    it("an export as PNG answers the prompt too", async () => {
      const viewer = await openedViewer();
      await dropSecond();
      click(t("export"));
      await flush();
      fireEvent.click(within(openDialog()).getByText("PNG"));
      click(t("export"));
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
      expect(viewer.platform.saveFile.mock.calls[0][2]).toBe("image/png");
    });

    it.each(["PDF", "PNG"])(
      "asks again when undo changes the document during the export as %s",
      async (format) => {
        const viewer = await openedViewer();
        await addCommentViaUi();
        const finishDownload = holdDownload(viewer);
        await dropSecond();
        click(t("export"));
        await flush();
        fireEvent.click(within(openDialog()).getByText(format));
        click(t("export"));
        await waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalledOnce());
        act(() => press("z", { ctrlKey: true }));
        expect(viewer.doc()!.annotations).toHaveLength(1);
        finishDownload();
        await waitFor(() => expect(viewer.store.getState().dialog).toBe("openAsk"));
        expect(viewer.store.getState().fileName).toBe("first.pdf");
        expect(selectDirty(viewer.store.getState())).toBe(true);
      },
    );

    it("a prompt left through another dialog does not open the file after a later export", async () => {
      const viewer = await openedViewer();
      await dropSecond();
      act(() => press("p", { ctrlKey: true }));
      expect(viewer.store.getState().dialog).toBe("print");
      click(t("cancel"));
      act(() => viewer.store.getState().openDialog("export"));
      click(t("export"));
      await waitFor(() => expect(viewer.store.getState().dialog).toBeNull());
      await flush();
      expect(viewer.platform.saveFile).toHaveBeenCalledOnce();
      expect(viewer.store.getState().fileName).toBe("first.pdf");
    });

    it("a failed save keeps the prompt for a file dropped meanwhile", async () => {
      vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
      let failSave: (e: Error) => void = () => undefined;
      const onSave = () => new Promise<void>((_, reject) => (failSave = reject));
      await openedViewer(true, { onSave });
      await dropSecond();
      click(t("save"));
      drop(fileOf(await makePdf(), "third.pdf", "application/pdf"));
      await flush();
      failSave(new Error("offline"));
      await flush();
      within(openDialog()).getByText(t("openAskBody", { name: "third.pdf" }));
    });

    it("an export cancelled while it runs keeps the prompt for a file dropped later", async () => {
      const viewer = await openedViewer();
      const finishDownload = holdDownload(viewer);
      await dropSecond();
      click(t("export"));
      await flush();
      click(t("export"));
      await waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalledOnce());
      click(t("cancel"));
      drop(fileOf(await makePdf(), "third.pdf", "application/pdf"));
      await flush();
      finishDownload();
      await flush();
      within(openDialog()).getByText(t("openAskBody", { name: "third.pdf" }));
    });

    it("an export cancelled while it runs leaves the export of a later prompt alone", async () => {
      const viewer = await openedViewer();
      const finishDownload = holdDownload(viewer);
      await dropSecond();
      click(t("export"));
      await flush();
      click(t("export"));
      await waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalledOnce());
      click(t("cancel"));
      drop(fileOf(await makePdf(), "third.pdf", "application/pdf"));
      await flush();
      click(t("export"));
      await flush();
      finishDownload();
      await flush();
      expect(viewer.store.getState().dialog).toBe("export");
      expect(viewer.store.getState().fileName).toBe("first.pdf");
      click(t("export"));
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("third.pdf"));
    });

    it("an export left through another dialog does not open the file after a later export", async () => {
      const viewer = await openedViewer();
      await dropSecond();
      click(t("export"));
      await flush();
      act(() => press("p", { ctrlKey: true }));
      expect(viewer.store.getState().dialog).toBe("print");
      click(t("cancel"));
      act(() => viewer.store.getState().openDialog("export"));
      click(t("export"));
      await waitFor(() => expect(viewer.store.getState().dialog).toBeNull());
      await flush();
      expect(viewer.platform.saveFile).toHaveBeenCalledOnce();
      expect(viewer.store.getState().fileName).toBe("first.pdf");
    });

    it("asks again for edits made during the host save that the host then marks as saved", async () => {
      let finishSave: () => void = () => undefined;
      const onSave = vi.fn(() => new Promise<void>((resolve) => (finishSave = resolve)));
      const viewer = await openedViewer(true, { onSave });
      await dropSecond();
      click(t("save"));
      await addCommentViaUi();
      act(() => viewer.handle.markSaved());
      finishSave();
      await flush();
      openDialog();
      expect(viewer.store.getState().fileName).toBe("first.pdf");
      expect(viewer.handle.isChangedSinceOpen()).toBe(true);
      // The second save has nothing newer to miss, so the file opens.
      click(t("save"));
      act(() => viewer.handle.markSaved());
      expect(viewer.handle.isChangedSinceOpen()).toBe(false);
      finishSave();
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
    });

    it("a host save of an earlier document does not vouch for the XFDF of the next one", async () => {
      let finishSave: () => void = () => undefined;
      const onSave = () => new Promise<void>((resolve) => (finishSave = resolve));
      const viewer = await renderViewer({
        onSave,
        file: { bytes: await makePdf(), name: "a.pdf" },
      });
      await addCommentViaUi();
      act(() => (document.activeElement as HTMLElement).blur());
      act(() => press("s", { ctrlKey: true }));
      await viewer.rerender({
        onSave,
        file: { bytes: await makePdf(2), name: "b.pdf" },
        xfdf: "<notxfdf/>",
      });
      await waitFor(() => expect(viewer.store.getState().hostXfdfClean).toBe(false));
      act(() => viewer.handle.markSaved());
      finishSave();
      await flush();
      expect(viewer.store.getState().fileName).toBe("b.pdf");
      expect(viewer.store.getState().hostXfdfClean).toBe(false);
      expect(viewer.handle.hostXfdfImported()).toBe(false);
    });

    describe("a file waiting for a host save the host already marked as saved", () => {
      const waiting = async () => {
        let finishSave: () => void = () => undefined;
        const onSave = () => new Promise<void>((resolve) => (finishSave = resolve));
        const viewer = await openedViewer(true, { onSave });
        await dropSecond();
        click(t("save"));
        act(() => viewer.handle.markSaved());
        return { viewer, finishSave: () => finishSave() };
      };

      it.each(["dropped by the user", "opened by the host"])(
        "does not replace a newer file %s",
        async (how) => {
          const { viewer, finishSave } = await waiting();
          const bytes = await makePdf();
          if (how === "opened by the host")
            await act(() => viewer.handle.open({ bytes, name: "third.pdf" }));
          else drop(fileOf(bytes, "third.pdf", "application/pdf"));
          await waitFor(() => expect(viewer.store.getState().fileName).toBe("third.pdf"));
          finishSave();
          await flush(300);
          expect(viewer.store.getState().fileName).toBe("third.pdf");
        },
      );

      it("does not open while a newer file is still being read", async () => {
        const { viewer, finishSave } = await waiting();
        const third = fileOf(await makePdf(), "third.pdf", "application/pdf");
        const finishRead = await holdRead(third);
        drop(third);
        finishSave();
        await flush(300);
        expect(viewer.store.getState().fileName).toBe("first.pdf");
        finishRead();
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("third.pdf"));
      });
    });

    it("importing XFDF from a file with another extension keeps the waiting file", async () => {
      let finishSave: () => void = () => undefined;
      const onSave = () => new Promise<void>((resolve) => (finishSave = resolve));
      const viewer = await openedViewer(true, { onSave });
      await dropSecond();
      click(t("save"));
      act(() => viewer.handle.markSaved());
      const xfdf = '<?xml version="1.0"?><xfdf xmlns="http://ns.adobe.com/xfdf/"><annots/></xfdf>';
      drop(fileOf(new TextEncoder().encode(xfdf), "notes.xml", "text/xml"));
      await waitFor(() => expect(viewer.store.getState().toasts).toHaveLength(1));
      finishSave();
      await flush();
      // The import changed the document after the save, so the waiting file is asked about again.
      within(openDialog()).getByText(t("openAskBody", { name: "second.pdf" }));
    });

    it.each(["PDF", "PNG"])(
      "a file chosen during the export as %s wins over the one waiting for it",
      async (format) => {
        const viewer = await openedViewer();
        const finishDownload = holdDownload(viewer);
        const second = fileOf(await makePdf(2), "second.pdf", "application/pdf");
        drop(second);
        await flush();
        click(t("export"));
        await flush();
        fireEvent.click(within(openDialog()).getByText(format));
        click(t("export"));
        await waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalledOnce());
        // The third file is so slow that the export ends first, and the second is slower still.
        const third = fileOf(await makePdf(), "third.pdf", "application/pdf");
        const head = third.slice(0, 1024);
        const headBytes = await head.arrayBuffer();
        let finishHead: () => void = () => undefined;
        head.arrayBuffer = () => new Promise((resolve) => (finishHead = () => resolve(headBytes)));
        third.slice = () => head;
        const finishSecond = await holdRead(second);
        drop(third);
        finishDownload();
        await flush();
        finishHead();
        await flush();
        // As PNG the document is still unsaved, so the third file is asked about.
        if (format === "PNG") {
          within(openDialog()).getByText(t("openAskBody", { name: "third.pdf" }));
          clickDontSave();
          await flush();
          finishHead();
        }
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("third.pdf"));
        finishSecond();
        await flush(300);
        const state = viewer.store.getState();
        expect([state.fileName, state.status, state.dialog]).toEqual(["third.pdf", "ready", null]);
      },
    );

    describe("the order of choosing decides, not the order of reading", () => {
      const slowText = async () => {
        const file = fileOf(new TextEncoder().encode("old"), "slow.txt", "text/plain");
        return { file, finishRead: await holdRead(file) };
      };

      it("for two dropped files", async () => {
        const viewer = await openedViewer(false);
        const { file, finishRead } = await slowText();
        drop(file);
        await dropSecond();
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
        finishRead();
        await flush();
        expect(viewer.store.getState().fileName).toBe("second.pdf");
      });

      it("for files handed to the host", async () => {
        const onPickFile = vi.fn(async () => undefined);
        const viewer = await renderViewer({ onPickFile });
        const { file, finishRead } = await slowText();
        drop(file);
        await dropSecond();
        await waitFor(() => expect(onPickFile).toHaveBeenCalledOnce());
        await waitFor(() => expect(viewer.store.getState().status).toBe("empty"));
        finishRead();
        await flush();
        expect(onPickFile).toHaveBeenCalledOnce();
      });

      it.each([
        ["cannot be fetched", () => new Response(null, { status: 404 })],
        ["cannot be opened", () => new Response(new Uint8Array([1, 0, 2, 0]))],
      ])("for a sample that %s", async (_, response) => {
        let finishFetch: () => void = () => undefined;
        const fetching = new Promise<Response>((r) => (finishFetch = () => r(response())));
        vi.spyOn(globalThis, "fetch").mockReturnValueOnce(fetching);
        const viewer = await renderViewer({ samples: [{ name: "sample.bin", url: "/sample" }] });
        fireEvent.click(viewer.getByRole("button", { name: /sample\.bin/ }));
        drop(fileOf(new TextEncoder().encode("new"), "newer.txt", "text/plain"));
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("newer.txt"));
        finishFetch();
        await flush();
        const state = viewer.store.getState();
        expect([state.fileName, state.status]).toEqual(["newer.txt", "ready"]);
      });

      it("for a sample whose pages are still being read", async () => {
        const sample = new Response((await makePdf()) as BodyInit);
        vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(sample);
        const viewer = await renderViewer({
          samples: [{ name: "sample.pdf", url: "/sample.pdf" }],
        });
        let dropped = false;
        viewer.store.subscribe((s) => {
          if (dropped || s.loadingMessage !== t("loadingPages")) return;
          dropped = true;
          drop(fileOf(new TextEncoder().encode("new"), "newer.txt", "text/plain"));
        });
        fireEvent.click(viewer.getByRole("button", { name: /sample\.pdf/ }));
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("newer.txt"));
        await flush(300);
        const state = viewer.store.getState();
        expect([state.fileName, state.mode, state.status]).toEqual(["newer.txt", "text", "ready"]);
      });

      it.each(["is still read", "is with onPickFile"])(
        "for a document the host opens while a picked file %s",
        async (when) => {
          let finishPick: () => void = () => undefined;
          const onPickFile = vi.fn(() => new Promise<void>((resolve) => (finishPick = resolve)));
          const viewer = await renderViewer({ onPickFile });
          const second = fileOf(await makePdf(2), "second.pdf", "application/pdf");
          const finishRead = await holdRead(second);
          drop(second);
          await flush();
          const read = when === "is still read";
          if (!read) {
            finishRead();
            await waitFor(() => expect(onPickFile).toHaveBeenCalledOnce());
          }
          const bytes = await makePdf();
          await act(() => viewer.handle.open({ bytes, name: "host.pdf" }));
          if (read) finishRead();
          else finishPick();
          await flush();
          const state = viewer.store.getState();
          expect([state.fileName, state.status]).toEqual(["host.pdf", "ready"]);
          expect(onPickFile).toHaveBeenCalledTimes(read ? 0 : 1);
        },
      );

      it("for a sample still being fetched", async () => {
        const sample = await makePdf();
        let finishFetch: () => void = () => undefined;
        const response = new Response(sample as BodyInit);
        const fetching = new Promise<Response>((r) => (finishFetch = () => r(response)));
        vi.spyOn(globalThis, "fetch").mockReturnValueOnce(fetching);
        const viewer = await renderViewer({
          samples: [{ name: "sample.pdf", url: "/sample.pdf" }],
        });
        fireEvent.click(viewer.getByRole("button", { name: /sample\.pdf/ }));
        await dropSecond();
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
        finishFetch();
        await flush(300);
        expect(viewer.store.getState().fileName).toBe("second.pdf");
      });
    });

    it("a slow document opened by the host closes a prompt shown meanwhile", async () => {
      const viewer = await openedViewer();
      const bytes = await makePdf();
      await act(async () => {
        const opening = viewer.handle.open({ bytes, name: "host.pdf" });
        viewer.store.setState({
          dialog: "openAsk",
          pendingOpen: fileOf(bytes, "second.pdf", "application/pdf"),
        });
        await opening;
      });
      const state = viewer.store.getState();
      expect([state.fileName, state.dialog, state.pendingOpen]).toEqual(["host.pdf", null, null]);
    });

    it.each(["header", "content"])(
      "a file whose %s can no longer be read is reported and leaves the document open",
      async (part) => {
        vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
        const viewer = await openedViewer(false);
        const gone = fileOf(await makePdf(), "gone.pdf", "application/pdf");
        const reject = () => Promise.reject(new Error("The file is gone"));
        if (part === "content") gone.arrayBuffer = reject;
        else gone.slice = () => Object.assign(new Blob(), { arrayBuffer: reject });
        drop(gone);
        await flush();
        const state = viewer.store.getState();
        expect([state.fileName, state.status]).toEqual(["first.pdf", "ready"]);
        expect(state.toasts.map((x) => x.message)).toContain("The file is gone");
      },
    );

    describe("an open text file stays", () => {
      const openedText = async (props: NinoxDocumentViewerProps = {}) => {
        const viewer = await renderViewer(props);
        const bytes = new TextEncoder().encode("hello");
        await act(() => viewer.handle.open({ bytes, name: "notes.txt" }));
        return viewer;
      };
      const expectText = (viewer: Awaited<ReturnType<typeof openedText>>) => {
        const state = viewer.store.getState();
        expect([state.fileName, state.text, state.status]).toEqual(["notes.txt", "hello", "ready"]);
      };

      it("when the password of another file is cancelled", async () => {
        const viewer = await openedText();
        drop(fileOf(await buildSignedPdf("fixture-only"), "locked.pdf", "application/pdf"));
        await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
        click(t("cancel"));
        await flush();
        expectText(viewer);
      });

      it("when another file cannot be opened", async () => {
        vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
        const viewer = await openedText();
        drop(fileOf(new Uint8Array([1, 0, 2, 0]), "data.xyz"));
        await flush();
        expectText(viewer);
        const messages = viewer.store.getState().toasts.map((x) => x.message);
        expect(messages).toContain(t("unsupportedFile", { name: "data.xyz" }));
      });

      it("when the host opens nothing for a picked file", async () => {
        const onPickFile = vi.fn(async () => undefined);
        const viewer = await openedText({ onPickFile });
        await dropSecond();
        await waitFor(() => expect(onPickFile).toHaveBeenCalledOnce());
        await flush();
        expectText(viewer);
      });
    });

    it("a file waiting for its password does not outlive a newer one", async () => {
      const viewer = await openedViewer(false);
      drop(fileOf(await buildSignedPdf("fixture-only"), "locked.pdf", "application/pdf"));
      await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
      await dropSecond();
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
      expect(viewer.store.getState().password).toBeNull();
      expect(viewer.store.getState().status).toBe("ready");
    });

    it("a document opened by the host closes the prompt of the replaced one", async () => {
      const viewer = await openedViewer();
      await dropSecond();
      const bytes = await makePdf();
      await act(() => viewer.handle.open({ bytes, name: "third.pdf" }));
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("third.pdf"));
      expect(viewer.store.getState().dialog).toBeNull();
      expect(viewer.store.getState().pendingOpen).toBeNull();
    });

    describe("a second host save while one is running", () => {
      const ctrl = (key: string) => {
        // The comment field keeps Ctrl+Z to itself.
        act(() => (document.activeElement as HTMLElement).blur());
        act(() => press(key, { ctrlKey: true }));
      };
      /** A viewer with one save running and a second one requested after another edit. */
      const twoSaves = async () => {
        const saves: { ok: () => void; fail: (e: Error) => void }[] = [];
        const onSave = vi.fn(() => new Promise<void>((ok, fail) => void saves.push({ ok, fail })));
        const viewer = await openedViewer(true, { onSave });
        ctrl("s");
        await addCommentViaUi();
        ctrl("s");
        expect(onSave).toHaveBeenCalledOnce();
        return { viewer, saves, onSave };
      };

      it("waits, so markSaved() never marks the state of another save", async () => {
        vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
        const { viewer, saves, onSave } = await twoSaves();
        saves[0].fail(new Error("offline"));
        await flush();
        expect(onSave).toHaveBeenCalledTimes(2);
        ctrl("z");
        expect(viewer.doc()!.annotations).toHaveLength(1);
        act(() => viewer.handle.markSaved());
        saves[1].ok();
        await flush();
        // The host has two comments, the document one.
        expect(selectDirty(viewer.store.getState())).toBe(true);
      });

      it("is skipped when the first one left nothing unsaved", async () => {
        const { viewer, saves, onSave } = await twoSaves();
        ctrl("z");
        act(() => viewer.handle.markSaved());
        saves[0].ok();
        await flush();
        expect(selectDirty(viewer.store.getState())).toBe(false);
        expect(onSave).toHaveBeenCalledOnce();
      });

      it("is skipped when another document was opened meanwhile", async () => {
        const { viewer, saves, onSave } = await twoSaves();
        await dropSecond();
        clickDontSave();
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
        await flush();
        await addCommentViaUi();
        saves[0].ok();
        await flush();
        expect(onSave).toHaveBeenCalledOnce();
        expect(selectDirty(viewer.store.getState())).toBe(true);
      });
    });

    it("a host save that ends after another document was opened leaves its edits unsaved", async () => {
      let finishSave: () => void = () => undefined;
      const onSave = vi.fn(() => new Promise<void>((resolve) => (finishSave = resolve)));
      const viewer = await openedViewer(true, { onSave });
      // The comment field keeps its keys to itself.
      act(() => (document.activeElement as HTMLElement).blur());
      act(() => press("s", { ctrlKey: true }));
      expect(onSave).toHaveBeenCalledOnce();
      await dropSecond();
      clickDontSave();
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
      await flush();
      await addCommentViaUi();
      act(() => viewer.handle.markSaved());
      finishSave();
      await flush();
      expect(selectDirty(viewer.store.getState())).toBe(true);
    });

    describe("a text file", () => {
      const utf8 = (text: string) => new TextEncoder().encode(text);
      const type = (viewer: Awaited<ReturnType<typeof renderViewer>>, text: string) =>
        act(() => viewer.store.setState({ text, textDirty: true }));

      /** An edited a.txt whose host save, started with Ctrl+S, still runs. */
      const saving = async () => {
        const finish: (() => void)[] = [];
        const saved: string[] = [];
        const onSaveText = (bytes: Uint8Array) => {
          saved.push(new TextDecoder().decode(bytes));
          return new Promise<void>((resolve) => void finish.push(resolve));
        };
        const viewer = await renderViewer({ onSaveText });
        await act(() => viewer.handle.open({ bytes: utf8("hello"), name: "a.txt" }));
        await flush();
        type(viewer, "one");
        press("s", { ctrlKey: true });
        await flush();
        expect(saved).toEqual(["one"]);
        return { viewer, saved, finish: (i: number) => act(async () => finish[i]?.()) };
      };

      it.each([
        ["unchanged since", ["one"]],
        ["edited since", ["one", "two"]],
      ])("Save waits for a running save, then opens the chosen file; %s", async (_, texts) => {
        const { viewer, saved, finish } = await saving();
        if (texts.length > 1) type(viewer, "two");
        await dropSecond();
        click(t("save"));
        await flush();
        expect(saved).toEqual(["one"]);
        await finish(0);
        await flush();
        await finish(1);
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
        expect(saved).toEqual(texts);
      });

      const openNext = async (viewer: Awaited<ReturnType<typeof renderViewer>>) => {
        drop(fileOf(utf8("other"), "b.txt", "text/plain"));
        await flush();
        clickDontSave();
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("b.txt"));
      };

      it("a save that ends after another file was opened does not touch that file", async () => {
        const { viewer, finish } = await saving();
        await openNext(viewer);
        await finish(0);
        await flush();
        expect(selectDirty(viewer.store.getState())).toBe(false);
      });

      it("markSaved() from the save of an earlier file leaves the next one unsaved", async () => {
        const { viewer, finish } = await saving();
        await openNext(viewer);
        type(viewer, "edited");
        act(() => viewer.handle.markSaved());
        expect(selectDirty(viewer.store.getState())).toBe(true);
        await finish(0);
        await flush();
        expect(selectDirty(viewer.store.getState())).toBe(true);
      });

      it("a save still waiting when the viewer closes writes nothing", async () => {
        const { viewer, saved, finish } = await saving();
        type(viewer, "two");
        press("s", { ctrlKey: true });
        cleanup();
        await finish(0);
        await flush();
        expect(saved).toEqual(["one"]);
      });

      it("a download that ends after another file was opened does not touch that file", async () => {
        const viewer = await renderViewer();
        await act(() => viewer.handle.open({ bytes: utf8("hello"), name: "a.txt" }));
        await flush();
        type(viewer, "one");
        const finishDownload = holdDownload(viewer);
        press("s", { ctrlKey: true });
        await flush();
        await openNext(viewer);
        await act(async () => finishDownload());
        await flush();
        expect(viewer.platform.saveFile).toHaveBeenCalledOnce();
        expect(selectDirty(viewer.store.getState())).toBe(false);
      });
    });

    describe("a PDF named .xfdf in upload mode, which the host does not take", () => {
      const editedUpload = async (props: NinoxDocumentViewerProps = {}) => {
        const onPickFile = vi.fn(async (_file: { name: string }) => undefined);
        const viewer = await renderViewer({ onPickFile, ...props });
        const bytes = await makePdf();
        await act(() => viewer.handle.open({ bytes, name: "first.pdf" }));
        await flush();
        await addCommentViaUi();
        return { viewer, onPickFile };
      };

      it("is reported without asking", async () => {
        const { viewer } = await editedUpload();
        drop(fileOf(await makePdf(), "notes.xfdf"));
        await flush();
        const { dialog, toasts } = viewer.store.getState();
        expect(dialog).toBeNull();
        const messages = toasts.map((x) => x.message);
        expect(messages).toEqual([t("unsupportedFile", { name: "notes.xfdf" })]);
      });

      it("leaves the file that waits for a save", async () => {
        let finishSave: () => void = () => undefined;
        const onSave = () => new Promise<void>((resolve) => (finishSave = resolve));
        const { viewer, onPickFile } = await editedUpload({ onSave });
        await dropSecond();
        click(t("save"));
        await flush();
        act(() => viewer.handle.markSaved());
        // The save ends while this file, no longer asked about, would still be read.
        const xfdfNamed = fileOf(await makePdf(), "notes.xfdf");
        await holdRead(xfdfNamed);
        drop(xfdfNamed);
        await flush();
        finishSave();
        await waitFor(() => expect(onPickFile).toHaveBeenCalledOnce());
        expect(onPickFile.mock.calls[0][0].name).toBe("second.pdf");
      });
    });

    it("Export of a text file downloads it, then opens the chosen file", async () => {
      const viewer = await renderViewer();
      drop(fileOf(new TextEncoder().encode("hello"), "a.txt", "text/plain"));
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("a.txt"));
      act(() => viewer.store.setState({ text: "edited", textDirty: true }));
      await dropSecond();
      click(t("export"));
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
      expect(viewer.platform.saveFile).toHaveBeenCalledOnce();
    });

    describe("a chosen file is dropped once the viewer is closed (#123)", () => {
      /** Upload mode with an edited document the host opened. */
      const uploading = async (props: NinoxDocumentViewerProps = {}, name = "first.pdf") => {
        const onPickFile = vi.fn(async () => undefined);
        const viewer = await renderViewer({ onPickFile, ...props });
        const isText = name.endsWith(".txt");
        const bytes = isText ? new TextEncoder().encode("hello") : await makePdf();
        await act(() => viewer.handle.open({ bytes, name }));
        await flush();
        if (isText) act(() => viewer.store.setState({ text: "edited", textDirty: true }));
        else await addCommentViaUi();
        return { viewer, onPickFile };
      };

      it("while it waits for a save", async () => {
        let finishSave: () => void = () => undefined;
        const onSave = () => new Promise<void>((resolve) => (finishSave = resolve));
        const { viewer, onPickFile } = await uploading({ onSave });
        await dropSecond();
        click(t("save"));
        act(() => viewer.handle.markSaved());
        cleanup();
        finishSave();
        await flush();
        expect(onPickFile).not.toHaveBeenCalled();
      });

      it.each(["first.pdf", "first.txt"])("while it waits for an export of %s", async (name) => {
        const { viewer, onPickFile } = await uploading({}, name);
        const finishDownload = holdDownload(viewer);
        await dropSecond();
        click(t("export"));
        await flush();
        if (name === "first.pdf") click(t("export"));
        await waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalledOnce());
        cleanup();
        finishDownload();
        await flush();
        expect(onPickFile).not.toHaveBeenCalled();
      });

      // A text file is read before the viewer decides to open it, a PDF after.
      it.each(["second.pdf", "second.txt"])("while %s is still being read", async (name) => {
        const onPickFile = vi.fn(async () => undefined);
        await renderViewer({ onPickFile });
        const isText = name.endsWith(".txt");
        const file = fileOf(isText ? new TextEncoder().encode("new") : await makePdf(), name);
        const finishRead = await holdRead(file);
        drop(file);
        await flush();
        cleanup();
        finishRead();
        await flush();
        expect(onPickFile).not.toHaveBeenCalled();
      });

      it.each([true, false])("while the file picker is open; upload mode: %s", async (upload) => {
        const onPickFile = vi.fn(async () => undefined);
        const viewer = await renderViewer(upload ? { onPickFile } : {});
        let pick: (files: File[]) => void = () => undefined;
        viewer.platform.pickFiles.mockReturnValueOnce(new Promise((resolve) => (pick = resolve)));
        fireEvent.click(viewer.getAllByRole("button", { name: t("openFile") })[0]);
        expect(viewer.platform.pickFiles).toHaveBeenCalledOnce();
        cleanup();
        pick([fileOf(await makePdf(), "second.pdf", "application/pdf")]);
        await flush(300);
        expect(onPickFile).not.toHaveBeenCalled();
        // Nor does the closed viewer open it, which nothing would clean up.
        const { fileName, status } = viewer.store.getState();
        expect([fileName, status]).toEqual(["", "empty"]);
      });
    });

    describe("in React StrictMode, which runs the unmount cleanup right after the first mount", () => {
      beforeEach(() => configure({ reactStrictMode: true }));
      afterEach(() => configure({ reactStrictMode: false }));

      it.each([false, true])("dropping and saving still work; upload mode: %s", async (upload) => {
        const onPickFile = vi.fn(async (_file: { name: string }) => undefined);
        const saved: { markSaved?: () => void } = {};
        const onSave = vi.fn(async () => saved.markSaved?.());
        const viewer = await renderViewer({ onSave, ...(upload ? { onPickFile } : {}) });
        saved.markSaved = () => viewer.handle.markSaved();
        drop(fileOf(await makePdf(), "first.pdf", "application/pdf"));
        await flush();
        if (upload) {
          expect(onPickFile).toHaveBeenCalledOnce();
          const bytes = await makePdf();
          await act(() => viewer.handle.open({ bytes, name: "first.pdf" }));
        }
        await waitFor(() => expect(viewer.store.getState().fileName).toBe("first.pdf"));
        await flush();
        await addCommentViaUi();
        await dropSecond();
        click(t("save"));
        if (upload) {
          await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(2));
          expect(onPickFile.mock.lastCall?.[0].name).toBe("second.pdf");
        } else await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
        expect(onSave).toHaveBeenCalledOnce();
      });
    });
  });

  describe("a file the viewer cannot open", () => {
    const binary = () => fileOf(new Uint8Array([1, 0, 2, 0]), "data.xyz");
    // Only the whole file shows that this is not text.
    const lateBinary = () => {
      const bytes = new Uint8Array(5000).fill(65);
      bytes[4000] = 0xff;
      return fileOf(bytes, "late.xyz");
    };

    it.each([
      ["data.xyz", binary],
      ["late.xyz", lateBinary],
    ])("%s is reported without asking; the document stays", async (name, file) => {
      const viewer = await openedViewer();
      drop(file());
      await flush();
      const state = viewer.store.getState();
      expect(state.dialog).toBeNull();
      expect(state.toasts.map((x) => x.message)).toContain(t("unsupportedFile", { name }));
      expect([state.fileName, state.status]).toEqual(["first.pdf", "ready"]);
      expect(selectDirty(state)).toBe(true);
    });

    it("keeps an edited text file open", async () => {
      const { store } = await renderViewer();
      drop(fileOf(new TextEncoder().encode("hello"), "a.txt", "text/plain"));
      await waitFor(() => expect(store.getState().fileName).toBe("a.txt"));
      act(() => store.setState({ text: "edited", textDirty: true }));
      drop(binary());
      await flush();
      const state = store.getState();
      expect([state.dialog, state.status, state.text]).toEqual([null, "ready", "edited"]);
    });

    it("still asks for UTF-8 text cut in the middle of a character", async () => {
      await openedViewer();
      drop(fileOf(new TextEncoder().encode("a" + "ä".repeat(2000)), "notes.unknown"));
      await flush();
      openDialog();
    });
  });

  describe("comment text still being typed", () => {
    /** A saved document with one comment, whose text field has the focus and unstored text. */
    const typing = async () => {
      const viewer = await openedViewer();
      const field = await waitFor(() => {
        const el = document.querySelector<HTMLTextAreaElement>("textarea.ndv-comment-text");
        expect(document.activeElement).toBe(el);
        return el!;
      });
      act(() => viewer.handle.markSaved());
      expect(unload()).toBe(false);
      fireEvent.change(field, { target: { value: "Typed" } });
      return { viewer, field };
    };
    const second = async () => fileOf(await makePdf(2), "second.pdf", "application/pdf");

    it("is asked about and stored before a dropped file replaces the document", async () => {
      const { viewer } = await typing();
      drop(await second());
      await flush();
      within(openDialog()).getByText(t("openAskBody", { name: "second.pdf" }));
      expect(viewer.doc()!.annotations[0].contents).toBe("Typed");
      clickDontSave();
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
      expect(selectDirty(viewer.store.getState())).toBe(false);
    });

    it("is asked about when typed while the new file is still being read", async () => {
      const viewer = await openedViewer();
      act(() => viewer.handle.markSaved());
      const file = await second();
      const finishRead = await holdRead(file);
      drop(file);
      const field = document.querySelector("textarea.ndv-comment-text")!;
      fireEvent.change(field, { target: { value: "Typed late" } });
      finishRead();
      await flush();
      openDialog();
      expect(viewer.doc()!.annotations[0].contents).toBe("Typed late");
    });

    it("warns before the page is left, until the text is back to the stored one", async () => {
      const { field } = await typing();
      expect(unload()).toBe(true);
      fireEvent.change(field, { target: { value: "" } });
      expect(unload()).toBe(false);
    });

    it("counts as unsaved in an answered comment once Edit anyway is confirmed", async () => {
      const { viewer, field } = await typing();
      fireEvent.blur(field);
      const { commit } = viewer.store.getState();
      const reply = { id: "r", author: "A", contents: "ok", createdAt: "2026-01-01T00:00:00Z" };
      act(() => commit((d) => addReply(d, d.annotations[0].id, reply)));
      act(() => viewer.handle.markSaved());
      fireEvent.change(field, { target: { value: "Changed" } });
      expect(unload()).toBe(false);
      fireEvent.click(within(openDialog()).getByRole("button", { name: t("editAnyway") }));
      expect(unload()).toBe(true);
    });

    it("is stored when the panel closes under it", async () => {
      const { viewer } = await typing();
      act(() => viewer.store.getState().setRightSidebar({ open: false }));
      await flush();
      expect(viewer.doc()!.annotations[0].contents).toBe("Typed");
    });
  });

  it("asks when the document is edited while the new file is still being read", async () => {
    const viewer = await openedViewer(false);
    const second = fileOf(await makePdf(2), "second.pdf", "application/pdf");
    const finishRead = await holdRead(second);
    drop(second);
    await addCommentViaUi();
    finishRead();
    await flush();
    within(openDialog()).getByText(t("closeAskTitle", { name: "first.pdf" }));
    expect(viewer.store.getState().fileName).toBe("first.pdf");
    expect(selectDirty(viewer.store.getState())).toBe(true);
  });

  it("asks again when the document is edited after Don't save, while the file is read", async () => {
    const viewer = await openedViewer();
    const second = fileOf(await makePdf(2), "second.pdf", "application/pdf");
    const finishRead = await holdRead(second);
    drop(second);
    await flush();
    clickDontSave();
    await flush();
    await addCommentViaUi();
    finishRead();
    await flush();
    openDialog();
    expect(viewer.store.getState().fileName).toBe("first.pdf");
    expect(viewer.doc()!.annotations).toHaveLength(2);
    // Nothing changes during the second read, so the file opens.
    clickDontSave();
    await flush();
    finishRead();
    await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
  });

  it.each([true, false])(
    "asks when the document is edited while the new PDF is parsed (unsaved changes before: %s)",
    async (dirty) => {
      const viewer = await openedViewer(dirty);
      let edited = false;
      viewer.store.subscribe((s) => {
        if (edited || s.loadingMessage !== t("loadingPages") || s.status !== "loading") return;
        edited = true;
        s.commit((d) => ({ ...d, formValues: { late: "edit" } }));
      });
      drop(fileOf(await makePdf(2), "second.pdf", "application/pdf"));
      await flush();
      if (dirty) clickDontSave();
      await waitFor(() => expect(edited && viewer.store.getState().dialog).toBe("openAsk"));
      const state = viewer.store.getState();
      expect(state.fileName).toBe("first.pdf");
      expect(state.status).toBe("ready");
      expect(viewer.doc()!.formValues).toEqual({ late: "edit" });
      clickDontSave();
      await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
    },
  );

  it("asks again before handing the file to the host when edited after Don't save", async () => {
    const onPickFile = vi.fn(async () => undefined);
    const viewer = await renderViewer({ onPickFile });
    const first = await makePdf();
    await act(() => viewer.handle.open({ bytes: first, name: "first.pdf" }));
    await flush();
    await addCommentViaUi();
    const second = fileOf(await makePdf(2), "second.pdf", "application/pdf");
    const finishRead = await holdRead(second);
    drop(second);
    await flush();
    clickDontSave();
    await flush();
    await addCommentViaUi();
    finishRead();
    await flush();
    openDialog();
    expect(onPickFile).not.toHaveBeenCalled();
    clickDontSave();
    await flush();
    finishRead();
    await waitFor(() => expect(onPickFile).toHaveBeenCalledOnce());
  });

  it("keeps another text file opened meanwhile, even with the same text", async () => {
    const { store } = await renderViewer();
    const openText = async (name: string) => {
      drop(fileOf(new TextEncoder().encode(name), name, "text/plain"));
      await waitFor(() => expect(store.getState().fileName).toBe(name));
      act(() => store.setState({ text: "same", textDirty: true }));
    };
    await openText("a.txt");
    const pdf = fileOf(await makePdf(), "slow.pdf", "application/pdf");
    const finishRead = await holdRead(pdf);
    drop(pdf);
    await flush();
    clickDontSave();
    act(() => store.getState().markSaved());
    await openText("b.txt");
    finishRead();
    await flush();
    const state = store.getState();
    expect([state.fileName, state.text, state.dialog]).toEqual(["b.txt", "same", null]);
  });

  it("ignores a drop while the host is still handling the previous file", async () => {
    let finishPick: () => void = () => undefined;
    const onPickFile = vi.fn(() => new Promise<void>((resolve) => (finishPick = resolve)));
    const viewer = await renderViewer({ onPickFile });
    const bytes = await makePdf();
    await act(() => viewer.handle.open({ bytes, name: "first.pdf" }));
    await flush();
    await addCommentViaUi();
    drop(fileOf(bytes, "second.pdf", "application/pdf"));
    await flush();
    clickDontSave();
    await waitFor(() => expect(onPickFile).toHaveBeenCalledOnce());
    drop(fileOf(bytes, "third.pdf", "application/pdf"));
    await flush();
    expect(viewer.store.getState().dialog).toBeNull();
    expect(viewer.store.getState().status).toBe("loading");
    finishPick();
    await flush();
    expect(onPickFile).toHaveBeenCalledOnce();
  });

  it("does not read the whole file before asking", async () => {
    await openedViewer();
    const second = fileOf(await makePdf(2), "second.pdf", "application/pdf");
    const read = vi.spyOn(second, "arrayBuffer");
    drop(second);
    await flush();
    openDialog();
    expect(read).not.toHaveBeenCalled();
  });

  it("imports a dropped XFDF without asking, as it merges into the document", async () => {
    const viewer = await openedViewer();
    const xfdf = '<?xml version="1.0"?><xfdf xmlns="http://ns.adobe.com/xfdf/"><annots/></xfdf>';
    drop(fileOf(new TextEncoder().encode(xfdf), "notes.xfdf"));
    await flush();
    expect(viewer.store.getState().dialog).toBeNull();
    expect(viewer.store.getState().fileName).toBe("first.pdf");
  });

  it("warns on page unload only while there are unsaved changes", async () => {
    const viewer = await openedViewer();
    expect(unload()).toBe(true);
    viewer.store.getState().markSaved();
    await flush();
    expect(unload()).toBe(false);
  });
});
