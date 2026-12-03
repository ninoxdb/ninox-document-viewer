import { fileURLToPath } from "node:url";
import { createCanvas, ImageData, loadImage, type Canvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import UTIF from "utif2";
import { detectFileKind, detectImageFormat } from "../fileType";
import { readImageSize } from "../image/imageSize";

/** Options for {@link renderThumbnail}. */
export interface ThumbnailOptions {
  /** Longest side of the thumbnail in pixels. Default 1024. Images are never enlarged. */
  maxSize?: number;
  /** JPEG quality 0..1. Default 0.8. */
  quality?: number;
  /**
   * Largest image the function decodes, in pixels (width × height). Default 100 000 000, which
   * needs about 400 MB while decoding and up to three times as much for a TIFF. Also limits
   * images embedded in a PDF page.
   */
  maxPixels?: number;
}

/** A thumbnail made by {@link renderThumbnail}. */
export interface Thumbnail {
  /** JPEG file contents on a white background. */
  bytes: Uint8Array;
  mimeType: "image/jpeg";
  width: number;
  height: number;
}

/** Thrown when an image declares more pixels than {@link ThumbnailOptions.maxPixels}. */
export class ThumbnailTooLargeError extends Error {
  constructor(
    readonly pixels: number,
    readonly maxPixels: number,
  ) {
    super(`Image has ${pixels} pixels, more than the allowed ${maxPixels}`);
    this.name = "ThumbnailTooLargeError";
  }
}

type Limits = Required<ThumbnailOptions>;

// The folder of the pdf.js that the import above loads, wherever the package manager put it. It
// reads from there, as file paths that must end in a slash, only the font and character map
// files a document needs.
const pdfjsDir = fileURLToPath(
  new URL("../../", import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs")),
);

/**
 * Renders a JPEG thumbnail of a file in Node.js, without a browser: page 1 of a PDF, or an image
 * (PNG, JPEG, GIF, BMP, WebP, AVIF, TIFF; the first frame of an animation, page 1 of a TIFF;
 * upright by the EXIF orientation, except for TIFF).
 *
 * Rendering runs on the calling thread and a crafted file can keep it busy for long. Servers
 * that take files from users should call it in a worker thread or child process with a timeout.
 *
 * @param bytes - File contents. The kind is read from the content, never from a name.
 * @param options - Size, quality and the pixel limit.
 * @returns The thumbnail, or null when the file has none: another file kind, HEIC, a CMYK TIFF
 *   or a DNG raw file, an image with an unreadable header, or a PDF that needs a password.
 * @throws {ThumbnailTooLargeError} When an image is larger than `maxPixels`.
 * @throws When the file is damaged.
 */
export async function renderThumbnail(
  bytes: Uint8Array,
  options: ThumbnailOptions = {},
): Promise<Thumbnail | null> {
  const limits: Limits = {
    maxSize: options.maxSize ?? 1024,
    quality: options.quality ?? 0.8,
    maxPixels: options.maxPixels ?? 100_000_000,
  };
  const kind = detectFileKind(bytes, "");
  if (kind === "pdf") return renderPdf(bytes, limits);
  if (kind === "image") return renderImage(bytes, limits);
  return null;
}

async function renderPdf(bytes: Uint8Array, limits: Limits): Promise<Thumbnail | null> {
  // pdf.js takes over the buffer, so it gets a copy. No XFA: the file is untrusted.
  const task = getDocument({
    data: bytes.slice(),
    enableXfa: false,
    maxImageSize: limits.maxPixels,
    // Without these, text in a standard font that the PDF does not embed is left to the fonts of
    // the machine, and is missing where there are none.
    standardFontDataUrl: `${pdfjsDir}standard_fonts/`,
    cMapUrl: `${pdfjsDir}cmaps/`,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: limits.maxSize / Math.max(base.width, base.height),
    });
    // The canvas comes from pdf.js: a package manager can give pdf.js a copy of the canvas library
    // of its own, and canvases and paths of two copies crash the process when they meet.
    const factory = doc.canvasFactory as { create(w: number, h: number): { canvas: Canvas } };
    const canvas = whiteCanvas(
      viewport.width,
      viewport.height,
      (w, h) => factory.create(w, h).canvas,
    );
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D,
      viewport,
    }).promise;
    return await encode(canvas, limits.quality);
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") return null;
    throw error;
  } finally {
    await task.destroy();
  }
}

async function renderImage(bytes: Uint8Array, limits: Limits): Promise<Thumbnail | null> {
  const format = detectImageFormat(bytes);
  const declared = format && readImageSize(bytes, format);
  if (!declared) return null;
  // Checked on the header, before a decoder allocates the pixels.
  refuseAbove(limits.maxPixels, declared.width * declared.height);
  // Always bytes: loadImage would read a string as a path or URL.
  const image = format === "tiff" ? decodeTiff(bytes, limits) : await loadImage(bytes);
  if (!image) return null;
  const scale = Math.min(1, limits.maxSize / Math.max(image.width, image.height));
  const canvas = whiteCanvas(image.width * scale, image.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return encode(canvas, limits.quality);
}

/**
 * Decodes page 1 of a TIFF whose directories {@link readImageSize} has checked.
 *
 * @returns The page, or null for CMYK, which the decoder converts only in browsers.
 */
function decodeTiff(bytes: Uint8Array, limits: Limits): Canvas | null {
  // The decoder reads a whole ArrayBuffer, so a view into a larger one is copied.
  const buffer = (
    bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
  ) as ArrayBuffer;
  try {
    // No maker notes: they hold further TIFF structures that nothing has checked.
    const decode = UTIF.decode as (buffer: ArrayBuffer, options: object) => UTIF.IFD[];
    const [page] = decode(buffer, { parseMN: false, debug: false });
    const tag = (id: number) => (page[`t${id}`] as number[] | undefined)?.[0];
    if (tag(262) === 5) return null;
    // The decoder allocates bits × samples for every pixel, and the file sets both: a page of
    // 64 bits per pixel counts as two pixels.
    const bits = (tag(258) ?? 1) * (tag(277) ?? 1);
    refuseAbove(limits.maxPixels, Math.ceil((tag(256)! * tag(257)! * Math.max(32, bits)) / 32));
    UTIF.decodeImage(buffer, page);
    const rgba = new Uint8ClampedArray(UTIF.toRGBA8(page).buffer);
    const canvas = createCanvas(page.width, page.height);
    canvas.getContext("2d").putImageData(new ImageData(rgba, page.width, page.height), 0, 0);
    return canvas;
  } catch (error) {
    if (error instanceof ThumbnailTooLargeError) throw error;
    // The decoder throws strings and TypeErrors for files it cannot read.
    throw new Error("TIFF decoding failed", { cause: error });
  }
}

function refuseAbove(maxPixels: number, pixels: number): void {
  if (pixels > maxPixels) throw new ThumbnailTooLargeError(pixels, maxPixels);
}

function whiteCanvas(
  width: number,
  height: number,
  create: (width: number, height: number) => Canvas = createCanvas,
): Canvas {
  const canvas = create(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

async function encode(canvas: Canvas, quality: number): Promise<Thumbnail> {
  const bytes = await canvas.encode("jpeg", Math.round(quality * 100));
  return { bytes, mimeType: "image/jpeg", width: canvas.width, height: canvas.height };
}
