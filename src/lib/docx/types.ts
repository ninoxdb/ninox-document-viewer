/** Image encoding for rasterised pages. */
export type PageImageFormat = "jpeg" | "png";

/** A rasterised band of a page and where it sits on the PDF page. */
export interface PdfPageImage {
  /** Encoded image (JPEG or PNG). */
  bytes: Uint8Array;
  /** Encoding of `bytes`. */
  format: PageImageFormat;
  /** PDF page width in points; the image spans the full width. */
  pageWidthPt: number;
  /** PDF page height in points. */
  pageHeightPt: number;
  /** Distance from the page's top edge to the image's top edge, in points. */
  imageTopPt: number;
  /** Height the image is drawn at, in points. */
  imageHeightPt: number;
}

/** Options passed to a {@link PageRasterizer}. */
export interface RasterizeOptions {
  /** Device pixels per CSS pixel; 2 ≈ 192 dpi. */
  scale: number;
  /** Image encoding. */
  format: PageImageFormat;
  /** JPEG quality between 0 and 1; ignored for PNG. */
  quality: number;
}

/**
 * Turns one rendered page into one or more PDF page images (more than one when the rendered page
 * is taller than its paper size).
 */
export type PageRasterizer = (
  page: HTMLElement,
  options: RasterizeOptions,
) => Promise<PdfPageImage[]>;
