import { AnnotationMode } from "pdfjs-dist/legacy/build/pdf.mjs";
import { closePdf, openPdf } from "./pdfjs.browser";

/** One rendered page. */
export interface RasterPage {
  blob: Blob;
  widthPt: number;
  heightPt: number;
}

/** Options for {@link rasterizePdf}. */
export interface RasterizeOptions {
  /** Pixels per inch; 72 renders one pixel per PDF unit. */
  dpi: number;
  /** Renders each page with this longest side in pixels instead of `dpi`. */
  longestSide?: number;
  mimeType: "image/png" | "image/jpeg";
  /** JPEG quality 0..1. */
  quality: number;
  /** Paint a white background (needed for JPEG; PNG keeps transparency otherwise). */
  background: boolean;
  onProgress?: (done: number, total: number) => void;
}

/** Largest raster in pixels; bigger pages are rendered at a lower resolution. */
export const MAX_PIXELS = 40_000_000;

/**
 * Renders every page of a PDF into images, one at a time to keep memory low.
 *
 * @param bytes - PDF to render (annotations should already be flattened).
 * @param options - Resolution and output format.
 * @returns Images in page order.
 */
export async function rasterizePdf(
  bytes: Uint8Array,
  options: RasterizeOptions,
): Promise<RasterPage[]> {
  const doc = await openPdf(bytes);
  const pages: RasterPage[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      let scale = options.longestSide
        ? options.longestSide / Math.max(base.width, base.height)
        : options.dpi / 72;
      const pixels = base.width * base.height * scale * scale;
      if (pixels > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / pixels);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available");
      if (options.background || options.mimeType === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
        intent: "print",
        annotationMode: AnnotationMode.ENABLE_STORAGE,
        background: options.background ? "#ffffff" : "rgba(0,0,0,0)",
      }).promise;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, options.mimeType, options.quality),
      );
      if (!blob) throw new Error("Image encoding failed");
      pages.push({ blob, widthPt: base.width, heightPt: base.height });
      page.cleanup();
      canvas.width = 0;
      options.onProgress?.(i, doc.numPages);
    }
  } finally {
    await closePdf(doc);
  }
  return pages;
}
