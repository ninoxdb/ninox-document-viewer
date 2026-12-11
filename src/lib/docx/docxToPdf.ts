import { PDFDocument } from "@cantoo/pdf-lib";
import { DocxExportError } from "./errors";
import { createBrowserRasterizer } from "./rasterize.browser";
import type { PageImageFormat, PageRasterizer, PdfPageImage, RasterizeOptions } from "./types";

/** Options for {@link docxPagesToPdf}. */
export interface DocxPdfOptions {
  /** Device pixels per CSS pixel. 2 gives sharp text at moderate size; 3 is print quality. */
  scale: number;
  /** PDF document title (shown in viewer title bars). */
  title: string;
  /** Page image encoding. Default `"jpeg"` (much smaller); use `"png"` for lossless output. */
  format?: PageImageFormat;
  /** JPEG quality between 0 and 1. Default `0.92`. */
  quality?: number;
  /** Called after each source page with the number done and the total. */
  onProgress?: (done: number, total: number) => void;
  /** Creation/modification date written to the PDF. Default: now. */
  date?: Date;
  /** Page rasteriser. Default: the browser SVG/canvas rasteriser. */
  rasterizer?: PageRasterizer;
}

/** Metadata for {@link assemblePdf}. */
export interface PdfMetadata {
  /** Document title. */
  title: string;
  /** Creation/modification date. */
  date: Date;
}

const PRODUCER = "NinoxDocumentViewer";

/**
 * Builds a PDF with one page per image, each image drawn at full page width.
 *
 * @param images - Page images in order.
 * @param metadata - Title and date for the PDF info dictionary.
 * @returns The PDF bytes.
 * @throws {DocxExportError} `no-pages` for an empty list, `pdf-failed` if an image cannot be
 *   embedded.
 */
export async function assemblePdf(
  images: readonly PdfPageImage[],
  metadata: PdfMetadata,
): Promise<Uint8Array> {
  if (images.length === 0) throw new DocxExportError("no-pages", "There are no pages to export.");
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setTitle(metadata.title, { showInWindowTitleBar: true });
  pdf.setProducer(PRODUCER);
  pdf.setCreator(PRODUCER);
  pdf.setCreationDate(metadata.date);
  pdf.setModificationDate(metadata.date);
  try {
    for (const image of images) {
      const embedded =
        image.format === "png" ? await pdf.embedPng(image.bytes) : await pdf.embedJpg(image.bytes);
      const page = pdf.addPage([image.pageWidthPt, image.pageHeightPt]);
      page.drawImage(embedded, {
        x: 0,
        y: image.pageHeightPt - image.imageTopPt - image.imageHeightPt,
        width: image.pageWidthPt,
        height: image.imageHeightPt,
      });
    }
  } catch (cause) {
    throw new DocxExportError("pdf-failed", "A page image could not be embedded in the PDF.", {
      cause,
    });
  }
  return pdf.save();
}

/**
 * Exports rendered DOCX pages to a PDF, client-side.
 *
 * Each page is rasterised (the PDF contains images, not selectable text) and placed on a PDF
 * page of the document's paper size. Pages taller than their paper size are split across
 * several PDF pages. The pages must be attached to the document and laid out.
 *
 * @param pages - The `element`s from {@link renderDocx}'s result, in order.
 * @param options - Scale, title and encoding.
 * @returns The PDF bytes.
 * @throws {DocxExportError} `no-pages`, `page-not-laid-out`, `image-load-failed`,
 *   `canvas-tainted`, `canvas-failed` or `pdf-failed`.
 * @example
 * ```ts
 * const bytes = await docxPagesToPdf(pages.map((p) => p.element), { scale: 2, title: "Report" });
 * const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
 * ```
 */
export async function docxPagesToPdf(
  pages: readonly HTMLElement[],
  options: DocxPdfOptions,
): Promise<Uint8Array> {
  if (pages.length === 0) throw new DocxExportError("no-pages", "There are no pages to export.");
  const rasterize = options.rasterizer ?? createBrowserRasterizer();
  const rasterOptions: RasterizeOptions = {
    scale: options.scale,
    format: options.format ?? "jpeg",
    quality: options.quality ?? 0.92,
  };
  const images: PdfPageImage[] = [];
  for (const [index, page] of pages.entries()) {
    images.push(...(await rasterize(page, rasterOptions)));
    options.onProgress?.(index + 1, pages.length);
  }
  return assemblePdf(images, { title: options.title, date: options.date ?? new Date() });
}
