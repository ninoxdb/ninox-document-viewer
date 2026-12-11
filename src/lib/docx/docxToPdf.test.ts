import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { makeJpegBytes, makePngBytes } from "../../../tests/fixtures/docx/factories";
import { assemblePdf, docxPagesToPdf } from "./docxToPdf";
import { DocxExportError } from "./errors";
import type { PageRasterizer, PdfPageImage } from "./types";

const DATE = new Date("2026-01-01T00:00:00Z");

function makePageImage(overrides: Partial<PdfPageImage> = {}): PdfPageImage {
  return {
    bytes: makeJpegBytes(),
    format: "jpeg",
    pageWidthPt: 595.3,
    pageHeightPt: 841.9,
    imageTopPt: 0,
    imageHeightPt: 841.9,
    ...overrides,
  };
}

describe("assemblePdf", () => {
  it("creates one page per image with the given page sizes", async () => {
    const bytes = await assemblePdf(
      [makePageImage(), makePageImage({ pageWidthPt: 612, pageHeightPt: 792, imageHeightPt: 400 })],
      { title: "Synthetic report", date: DATE },
    );

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 595.3, height: 841.9 });
    expect(pdf.getPage(1).getSize()).toEqual({ width: 612, height: 792 });
  });

  it("writes title, producer and dates", async () => {
    const bytes = await assemblePdf([makePageImage()], { title: "Synthetic report", date: DATE });

    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(pdf.getTitle()).toBe("Synthetic report");
    expect(pdf.getProducer()).toBe("NinoxDocumentViewer");
    expect(pdf.getCreator()).toBe("NinoxDocumentViewer");
    expect(pdf.getCreationDate()).toEqual(DATE);
    expect(pdf.getModificationDate()).toEqual(DATE);
  });

  it("embeds PNG images", async () => {
    const bytes = await assemblePdf([makePageImage({ bytes: makePngBytes(), format: "png" })], {
      title: "t",
      date: DATE,
    });

    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it("throws no-pages for an empty list", async () => {
    await expect(assemblePdf([], { title: "t", date: DATE })).rejects.toMatchObject({
      code: "no-pages",
    });
  });

  it("throws pdf-failed when an image cannot be embedded", async () => {
    const broken = makePageImage({ bytes: new Uint8Array([1, 2, 3]) });

    await expect(assemblePdf([broken], { title: "t", date: DATE })).rejects.toMatchObject({
      name: "DocxExportError",
      code: "pdf-failed",
    });
  });
});

describe("docxPagesToPdf", () => {
  function makePages(count: number): HTMLElement[] {
    return Array.from({ length: count }, () => document.createElement("section"));
  }

  it("rasterises every page with the options and reports progress", async () => {
    const pages = makePages(2);
    const rasterizer = vi.fn<PageRasterizer>(async () => [makePageImage()]);
    const onProgress = vi.fn();

    const bytes = await docxPagesToPdf(pages, {
      scale: 3,
      title: "t",
      format: "png",
      quality: 0.5,
      date: DATE,
      rasterizer,
      onProgress,
    });

    expect(rasterizer).toHaveBeenCalledTimes(2);
    expect(rasterizer).toHaveBeenNthCalledWith(1, pages[0], {
      scale: 3,
      format: "png",
      quality: 0.5,
    });
    expect(rasterizer).toHaveBeenNthCalledWith(2, pages[1], {
      scale: 3,
      format: "png",
      quality: 0.5,
    });
    expect(onProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });

  it("defaults to JPEG at quality 0.92 and adds every slice as a page", async () => {
    const rasterizer = vi.fn<PageRasterizer>(async () => [makePageImage(), makePageImage()]);

    const bytes = await docxPagesToPdf(makePages(1), { scale: 2, title: "t", rasterizer });

    expect(rasterizer.mock.calls[0][1]).toEqual({ scale: 2, format: "jpeg", quality: 0.92 });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });

  it("throws no-pages for an empty page list", async () => {
    await expect(docxPagesToPdf([], { scale: 2, title: "t" })).rejects.toBeInstanceOf(
      DocxExportError,
    );
  });

  it("propagates rasterizer errors", async () => {
    const rasterizer: PageRasterizer = async () => {
      throw new DocxExportError("canvas-tainted", "x");
    };

    await expect(
      docxPagesToPdf(makePages(1), { scale: 2, title: "t", rasterizer }),
    ).rejects.toMatchObject({ code: "canvas-tainted" });
  });

  it("uses the browser rasterizer by default, which rejects pages without layout", async () => {
    const page = document.createElement("section");
    document.body.append(page);

    await expect(docxPagesToPdf([page], { scale: 2, title: "t" })).rejects.toMatchObject({
      code: "page-not-laid-out",
    });
    page.remove();
  });
});
