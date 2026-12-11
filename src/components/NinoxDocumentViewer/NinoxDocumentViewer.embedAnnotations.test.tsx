/**
 * Host handle for storing annotations inside the PDF (FF104 spec B8–B10): `canEmbedAnnotations`,
 * `isViewerOutput`, `hostXfdfImported`, `exportAnnotatedPdf`, and layer toggles not counting as
 * a document change.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from "@cantoo/pdf-lib";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildLayeredPdf } from "../../../tests/fixtures/layeredPdf";
import { buildSignedPdf } from "../../../tests/fixtures/signedPdf";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { deletePages, rotatePages, setLayerVisibility } from "../../lib/model/mutations";
import {
  addCommentViaUi,
  flush,
  makePdf,
  openDialog,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerHandle } from "./NinoxDocumentViewer";

/**
 * Opens a host file whose page and attachment changes are saved (spec-hardening D-6); without
 * `structuralSave` a host file refuses them. Waits for the structural gate inputs.
 */
async function openStructural(bytes: Uint8Array) {
  const viewer = await renderViewer({ file: { bytes, name: "doc.pdf" }, structuralSave: true });
  await flush(150);
  return viewer;
}

/** The B8 methods; declared here so the test also runs before they exist on the type. */
type EmbedHandle = NinoxDocumentViewerHandle & {
  canEmbedAnnotations(): Promise<boolean>;
  isViewerOutput(): boolean;
  hostXfdfImported(): boolean;
  exportAnnotatedPdf(): Promise<Uint8Array>;
};

const h = (viewer: RenderedViewer) => viewer.handle as EmbedHandle;

const ENCRYPTED_PDF = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, "../../../tests/fixtures/documents/encrypted.pdf")),
);
/** Fixture-only password of `tests/fixtures/documents/encrypted.pdf` (see tests/e2e/support/files.ts). */
const ENCRYPTED_FIXTURE_PASSWORD = "test";

const SQUARE_XFDF = xfdfDocument(
  '<square page="0" rect="100,100,200,200" color="#FF0000" name="host-square" title="Stored" />',
);

/** A pdf-lib PDF (Producer is pdf-lib's) with the given Info title and author. */
async function pdfWithInfo(title: string, author: string, pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf(pages));
  doc.setTitle(title);
  doc.setAuthor(author);
  return doc.save({ useObjectStreams: false });
}

/** A one-page PDF with a signature widget only in the page `/Annots`, not in the AcroForm `/Fields`. */
async function pdfWithPageSignatureWidget({
  inherited,
  signed,
}: {
  inherited: boolean;
  signed: boolean;
}) {
  const doc = await PDFDocument.load(await makePdf());
  const { context } = doc;
  const field = {
    FT: "Sig",
    T: PDFString.of("hidden"),
    ...(signed ? { V: context.obj({ Type: "Sig" }) } : {}),
  };
  const widget = { Type: "Annot", Subtype: "Widget", Rect: [0, 0, 100, 50] };
  const widgetDict = inherited
    ? context.obj({ ...widget, Parent: context.register(context.obj(field)) })
    : context.obj({ ...widget, ...field });
  doc.getPage(0).node.addAnnot(context.register(widgetDict));
  return doc.save({ useObjectStreams: false });
}

/** A one-page PDF whose catalog has a `/Perms` entry (e.g. a certification signature). */
async function pdfWithPerms(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf());
  doc.catalog.set(
    PDFName.of("Perms"),
    doc.context.obj({ DocMDP: doc.context.obj({ Type: "Sig" }) }),
  );
  return doc.save({ useObjectStreams: false });
}

function ids(viewer: RenderedViewer): string[] {
  return (viewer.doc()?.annotations ?? []).map((a) => a.id).sort();
}

/** Object numbers of the `/D /ON` and `/D /OFF` lists of a PDF's optional content. */
async function layerState(bytes: Uint8Array): Promise<{ on: number[]; off: number[] }> {
  const doc = await PDFDocument.load(bytes);
  const props = doc.catalog.lookupMaybe(PDFName.of("OCProperties"), PDFDict);
  const config = props?.lookupMaybe(PDFName.of("D"), PDFDict);
  const list = (key: string) => {
    const array = config?.lookupMaybe(PDFName.of(key), PDFArray);
    return (array?.asArray() ?? [])
      .filter((o): o is PDFRef => o instanceof PDFRef)
      .map((r) => r.objectNumber)
      .sort((a, b) => a - b);
  };
  // Without explicit lists every group is on (BaseState ON).
  return { on: list("ON"), off: list("OFF") };
}

describe("NinoxDocumentViewer embedding annotations in the PDF", { timeout: 30000 }, () => {
  describe("canEmbedAnnotations", () => {
    it("is true for a plain PDF", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(2), name: "doc.pdf" } });

      expect(await h(viewer).canEmbedAnnotations()).toBe(true);
    });

    it("is true for a plain PDF with an annotation added", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });
      await addCommentViaUi();

      expect(await h(viewer).canEmbedAnnotations()).toBe(true);
    });

    it("is false for a signed PDF right after open resolves (signature info not yet in the store)", async () => {
      const viewer = await renderViewer();
      const handle = h(viewer);

      await handle.open({ bytes: await buildSignedPdf(), name: "signed.pdf" });
      // No flush: the store's signatureFields are filled asynchronously after open.
      const result = await handle.canEmbedAnnotations();
      await flush();

      expect(result).toBe(false);
    });

    it("is false for a signed PDF after everything settled", async () => {
      const viewer = await renderViewer({
        file: { bytes: await buildSignedPdf(), name: "signed.pdf" },
      });
      await flush(100);

      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });

    it.each([
      ["with its own /FT", () => pdfWithPageSignatureWidget({ inherited: false, signed: true })],
      [
        "inheriting /FT from its /Parent",
        () => pdfWithPageSignatureWidget({ inherited: true, signed: true }),
      ],
    ])("is false for a signed widget only in the page /Annots %s", async (_case, build) => {
      const viewer = await renderViewer({ file: { bytes: await build(), name: "doc.pdf" } });

      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });

    it("is true for an unsigned signature widget (no /V)", async () => {
      const bytes = await pdfWithPageSignatureWidget({ inherited: true, signed: false });
      const viewer = await renderViewer({ file: { bytes, name: "doc.pdf" } });

      expect(await h(viewer).canEmbedAnnotations()).toBe(true);
    });

    it("is false for a PDF with a catalog /Perms entry", async () => {
      const viewer = await renderViewer({ file: { bytes: await pdfWithPerms(), name: "doc.pdf" } });

      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });

    it("is false for a PDF opened with a password", async () => {
      const viewer = await renderViewer({ file: { bytes: ENCRYPTED_PDF, name: "secret.pdf" } });
      await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
      const input = openDialog().querySelector<HTMLInputElement>("input[type=password]")!;
      fireEvent.change(input, { target: { value: ENCRYPTED_FIXTURE_PASSWORD } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), {
        timeout: 8000,
      });
      await flush();
      expect(viewer.doc()?.pages.length).toBeGreaterThan(0);

      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });

    it("is false after a page was deleted", async () => {
      const viewer = await openStructural(await makePdf(2));
      act(() => viewer.store.getState().commit((d) => deletePages(d, [d.pages[1].id])));

      expect(viewer.doc()?.pages).toHaveLength(1);
      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });

    it("is false after a page was rotated", async () => {
      const viewer = await openStructural(await makePdf(2));
      act(() => viewer.store.getState().commit((d) => rotatePages(d, [d.pages[0].id], 90)));

      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });

    it("is false after the pages were reordered", async () => {
      const viewer = await openStructural(await makePdf(2));
      act(() => viewer.store.getState().commit((d) => ({ ...d, pages: [d.pages[1], d.pages[0]] })));

      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });

    it("is false for an image", async () => {
      const { makePngBytes } = await import("../../../tests/fixtures/docx/factories");
      const viewer = await renderViewer({ file: { bytes: makePngBytes(), name: "photo.png" } });

      expect(await h(viewer).canEmbedAnnotations()).toBe(false);
    });
  });

  describe("isViewerOutput", () => {
    it("is false for a PDF another producer wrote", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });

      expect(h(viewer).isViewerOutput()).toBe(false);
    });
  });

  describe("hostXfdfImported", () => {
    it("is true when no xfdf was given", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });

      expect(h(viewer).hostXfdfImported()).toBe(true);
    });

    it("is true for a valid xfdf", async () => {
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        xfdf: SQUARE_XFDF,
      });

      expect(ids(viewer)).toEqual(["host-square"]);
      expect(h(viewer).hostXfdfImported()).toBe(true);
    });

    it("is false for a malformed xfdf", async () => {
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        xfdf: '<xfdf xmlns="http://ns.adobe.com/xfdf/"><annots><square',
      });

      expect(h(viewer).hostXfdfImported()).toBe(false);
    });

    it("is false for an xfdf that parsed with warnings", async () => {
      // A wrong root element is a parse warning, not an error; its annotations still import.
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        xfdf: SQUARE_XFDF.replace(/<xfdf\b/, "<notxfdf").replace(/<\/xfdf>/, "</notxfdf>"),
      });

      expect(h(viewer).hostXfdfImported()).toBe(false);
    });
  });

  describe("exportAnnotatedPdf", () => {
    it("keeps the source title and author and marks the output as the viewer's", async () => {
      const viewer = await renderViewer({
        file: { bytes: await pdfWithInfo("Source Title", "Source Author"), name: "doc.pdf" },
        author: "Viewer User",
      });
      await addCommentViaUi();

      const out = await PDFDocument.load(await h(viewer).exportAnnotatedPdf(), {
        updateMetadata: false,
      });

      expect(out.getTitle()).toBe("Source Title");
      expect(out.getAuthor()).toBe("Source Author");
      expect(out.getProducer()).toBe("NinoxDocumentViewer");
    });

    it("round-trips annotations with stable ids and is recognised as viewer output", async () => {
      const first = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });
      await addCommentViaUi();
      const [added] = ids(first);
      expect(added).toBeTruthy();
      const savedXfdf = first.handle.exportXfdf();
      const bytes = await h(first).exportAnnotatedPdf();
      first.unmount();

      const reopened = await renderViewer({ file: { bytes, name: "doc.pdf" } });
      expect(ids(reopened)).toEqual([added]);
      expect(h(reopened).isViewerOutput()).toBe(true);
      expect(await h(reopened).canEmbedAnnotations()).toBe(true);
      reopened.unmount();

      // The legacy-viewer fallback case: same ids in the stored xfdf replace, never duplicate.
      const merged = await renderViewer({ file: { bytes, name: "doc.pdf" }, xfdf: savedXfdf });
      expect(ids(merged)).toEqual([added]);
    });

    it("includes host xfdf annotations imported on open", async () => {
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        xfdf: SQUARE_XFDF,
      });
      const bytes = await h(viewer).exportAnnotatedPdf();
      viewer.unmount();

      const reopened = await renderViewer({ file: { bytes, name: "doc.pdf" } });

      expect(ids(reopened)).toEqual(["host-square"]);
    });

    it("rejects when the export reports a warning", async () => {
      const viewer = await openStructural(await makePdf());
      act(() =>
        viewer.store.getState().commit((d) => ({
          ...d,
          attachments: [
            {
              id: "att-1",
              name: "missing.txt",
              mimeType: "text/plain",
              description: "",
              relationship: "Unspecified",
              sourceKey: "no-such-source",
              createdAt: new Date(0).toISOString(),
            },
          ],
        })),
      );
      // Sanity: the plain export only warns (ATTACHMENT_MISSING) and still resolves.
      await expect(viewer.handle.exportPdf()).resolves.toBeInstanceOf(Uint8Array);

      await expect(h(viewer).exportAnnotatedPdf()).rejects.toBeTruthy();
    });
  });

  describe("layers (D10)", () => {
    async function openLayered() {
      const { bytes, ids: groupIds } = await buildLayeredPdf({
        layers: [
          { name: "Shown", color: [1, 0, 0], rect: [10, 10, 50, 50] },
          { name: "Hidden", hidden: true, color: [0, 0, 1], rect: [70, 10, 50, 50] },
        ],
      });
      const viewer = await renderViewer({ file: { bytes, name: "layers.pdf" } });
      await waitFor(() => expect(viewer.store.getState().layers.length).toBeGreaterThan(0));
      const page = viewer.doc()!.pages[0].source;
      if (page.kind !== "pdf") throw new Error("expected a PDF page");
      const toggle = () =>
        act(() =>
          viewer.store.getState().commit(
            (d) =>
              setLayerVisibility(d, page.sourceKey, {
                [groupIds[0]]: false,
                [groupIds[1]]: true,
              }),
            true,
          ),
        );
      return { viewer, bytes, toggle };
    }

    it("toggling a layer is not a document change", async () => {
      const { viewer, toggle } = await openLayered();

      toggle();

      expect(viewer.handle.isChangedSinceOpen()).toBe(false);
    });

    it("exports the layer state the file was opened with, even after a toggle", async () => {
      const { viewer, bytes, toggle } = await openLayered();
      toggle();

      const exported = await h(viewer).exportAnnotatedPdf();

      expect(await layerState(exported)).toEqual(await layerState(bytes));
    });

    it("still counts an annotation added after a layer toggle as a change", async () => {
      const { viewer, toggle } = await openLayered();
      toggle();

      await addCommentViaUi();

      expect(viewer.handle.isChangedSinceOpen()).toBe(true);
    });
  });
});
