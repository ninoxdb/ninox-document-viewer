/** AC5: "Download original" entry, `allowSave={false}`, and a host-owned `file`. */
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { loadSampleDocx, makePngBytes } from "../../../tests/fixtures/docx/factories";
import {
  actionNames,
  fakePlatform,
  fileOf,
  flush,
  makePdf,
  openMainMenu,
  press,
  renderViewer,
} from "../../test/renderViewer";

const DOWNLOAD_ORIGINAL = /download original/i;
const SAVE_LIKE = /save|export|download/i;

async function renderPdf(props: Parameters<typeof renderViewer>[0] = {}) {
  return renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, ...props });
}

describe("NinoxDocumentViewer host actions", { timeout: 30000 }, () => {
  describe("onDownloadOriginal", () => {
    it("adds no entry when it is not set", async () => {
      await renderPdf();

      expect(openMainMenu()).not.toContainEqual(expect.stringMatching(DOWNLOAD_ORIGINAL));
    });

    it("adds a main menu entry that calls it", async () => {
      const onDownloadOriginal = vi.fn();
      await renderPdf({ onDownloadOriginal });

      openMainMenu();
      fireEvent.click(screen.getByRole("menuitem", { name: DOWNLOAD_ORIGINAL }));

      expect(onDownloadOriginal).toHaveBeenCalledTimes(1);
    });

    it("adds a title bar action that calls it when the title bar is shown", async () => {
      const onDownloadOriginal = vi.fn();
      await renderPdf({ onDownloadOriginal, titleBar: true });

      fireEvent.click(screen.getByRole("button", { name: DOWNLOAD_ORIGINAL }));

      expect(onDownloadOriginal).toHaveBeenCalledTimes(1);
    });
  });

  describe("allowSave={false}", () => {
    it("offers no save, export or download action for a PDF", async () => {
      await renderPdf({ allowSave: false });

      openMainMenu();

      expect(actionNames()).not.toContainEqual(expect.stringMatching(SAVE_LIKE));
    });

    it("offers no save, export or download action for a DOCX", async () => {
      await renderViewer({
        file: { bytes: loadSampleDocx(), name: "letter.docx" },
        allowSave: false,
      });

      openMainMenu();

      expect(actionNames()).not.toContainEqual(expect.stringMatching(SAVE_LIKE));
    });

    it.each([{ ctrlKey: true }, { metaKey: true }])("ignores %o+S", async (mod) => {
      const viewer = await renderPdf({ allowSave: false });

      press("s", mod);
      await flush();

      expect(viewer.store.getState().dialog).toBeNull();
      expect(document.querySelector("dialog[open]")).toBeNull();
      expect(viewer.platform.saveFile).not.toHaveBeenCalled();
    });
  });

  describe("host-owned file", () => {
    it("has no Open entry in the main menu", async () => {
      await renderPdf();

      expect(openMainMenu()).not.toContainEqual(expect.stringMatching(/open file/i));
    });

    it("has no Open action in the title bar", async () => {
      await renderPdf({ titleBar: true });

      expect(actionNames()).not.toContainEqual(expect.stringMatching(/open file/i));
    });

    it.each([{ ctrlKey: true }, { metaKey: true }])("ignores %o+O", async (mod) => {
      const platform = fakePlatform({
        pickFiles: vi.fn(async () => [fileOf(makePngBytes(), "other.png", "image/png")]),
      });
      const viewer = await renderPdf({ platform });

      press("o", mod);
      await flush(100);

      expect(platform.pickFiles).not.toHaveBeenCalled();
      expect(viewer.store.getState().fileName).toBe("doc.pdf");
    });

    it("ignores a plain drop of another file", async () => {
      const viewer = await renderPdf();
      const before = viewer.doc();
      const root = viewer.container.querySelector(".ndv")!;
      const dataTransfer = {
        types: ["Files"],
        files: [fileOf(makePngBytes(), "other.png", "image/png")],
      };

      fireEvent.dragOver(root, { dataTransfer });
      fireEvent.drop(root, { dataTransfer });
      await flush(200);

      expect(viewer.store.getState().fileName).toBe("doc.pdf");
      expect(viewer.doc()).toBe(before);
    });
  });
});
