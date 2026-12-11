/** AC4: host close button and the Escape order that ends in `onClose`. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { loadSampleDocx } from "../../../tests/fixtures/docx/factories";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import {
  chooseTool,
  clickOnPage,
  flush,
  makePdf,
  openDialog,
  press,
  renderViewer,
} from "../../test/renderViewer";

const ENCRYPTED_PDF = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, "../../../tests/fixtures/documents/encrypted.pdf")),
);
const SQUARE_XFDF = xfdfDocument(
  '<square page="0" rect="100,100,200,200" color="#FF0000" name="stored-square" title="Stored" />',
);

const closeButtons = () => screen.queryAllByRole("button", { name: "Close" });

/** Escape as a browser delivers it to an open modal `<dialog>`: keydown, then `cancel`. */
function escapeInDialog(dialog: HTMLElement) {
  fireEvent.keyDown(dialog, { key: "Escape" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
}

async function renderPdf(props: Parameters<typeof renderViewer>[0] = {}) {
  return renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, ...props });
}

describe("NinoxDocumentViewer onClose", { timeout: 30000 }, () => {
  describe("close button", () => {
    it("is absent without onClose", async () => {
      await renderPdf();

      expect(closeButtons()).toHaveLength(0);
    });

    it("is shown for an open PDF and calls onClose once per click", async () => {
      const onClose = vi.fn();
      await renderPdf({ onClose });

      expect(closeButtons()).toHaveLength(1);
      fireEvent.click(closeButtons()[0]);

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("is shown for an open DOCX", async () => {
      const onClose = vi.fn();
      const viewer = await renderViewer({
        file: { bytes: loadSampleDocx(), name: "letter.docx" },
        onClose,
      });
      expect(viewer.store.getState().mode).toBe("docx");

      expect(closeButtons()).toHaveLength(1);
      fireEvent.click(closeButtons()[0]);

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("is shown when the document failed to open", async () => {
      const onClose = vi.fn();
      const viewer = await renderViewer({
        file: { bytes: new TextEncoder().encode("%PDF-1.7 broken"), name: "broken.pdf" },
        onClose,
      });
      expect(viewer.store.getState().status).toBe("error");

      expect(closeButtons()).toHaveLength(1);
      fireEvent.click(closeButtons()[0]);

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("Escape", () => {
    it("calls onClose once when nothing else uses it", async () => {
      const onClose = vi.fn();
      await renderPdf({ onClose });

      press("Escape");

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("closes only the export dialog when it is open", async () => {
      const onClose = vi.fn();
      const viewer = await renderPdf({ onClose });
      press("s", { ctrlKey: true });
      await flush();
      expect(viewer.store.getState().dialog).toBe("export");

      escapeInDialog(openDialog());
      await flush();

      expect(viewer.store.getState().dialog).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("closes only the password dialog when it is open", async () => {
      const onClose = vi.fn();
      const viewer = await renderViewer({
        file: { bytes: ENCRYPTED_PDF, name: "secret.pdf" },
        onClose,
      });
      await vi.waitFor(() => expect(viewer.store.getState().password).not.toBeNull());

      escapeInDialog(openDialog());
      await flush();

      expect(viewer.store.getState().password).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("cancels only an unfinished polygon", async () => {
      const onClose = vi.fn();
      const viewer = await renderPdf({ onClose });
      chooseTool("Draw", "Polygon");
      await clickOnPage(0, { x: 20, y: 20 });
      await clickOnPage(0, { x: 80, y: 40 });
      expect(document.querySelectorAll(".ndv-page [data-annotation-id]")).toHaveLength(1);

      press("Escape");
      await flush();

      expect(document.querySelectorAll(".ndv-page [data-annotation-id]")).toHaveLength(0);
      expect(viewer.store.getState().tool).toBe("polygon");
      expect(viewer.doc()?.annotations).toHaveLength(0);
      expect(onClose).not.toHaveBeenCalled();
    });

    it("first clears the selection, then closes", async () => {
      const onClose = vi.fn();
      const viewer = await renderPdf({ onClose, xfdf: SQUARE_XFDF });
      viewer.store.getState().select({ kind: "annotation", ids: ["stored-square"] });

      press("Escape");

      expect(viewer.store.getState().selection).toBeNull();
      expect(onClose).not.toHaveBeenCalled();

      press("Escape");

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
