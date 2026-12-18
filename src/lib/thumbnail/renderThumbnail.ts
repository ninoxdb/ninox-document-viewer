import {
  createCanvas,
  ImageData,
  loadImage,
  type Canvas,
  type SKRSContext2D,
} from "@napi-rs/canvas";
import { getDocument, ImageKind, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import UTIF from "utif2";
import { detectFileKind, detectImageFormat } from "../fileType";
import { readJpegOrientation } from "../image/exif";
import { readImageSize } from "../image/imageSize";
import { nodeDocumentOptions } from "../pdf/pdfjs.node";
import { ThumbnailTooLargeError } from "./errors";

/** Options for {@link renderThumbnail}. */
export interface ThumbnailOptions {
  /** Longest side of the thumbnail in pixels. Default 1024. Images are never enlarged. */
  maxSize?: number;
  /** JPEG quality 0..1. Default 0.8. */
  quality?: number;
  /**
   * Largest image the function decodes, in pixels (width × height). Default 100 000 000, which
   * needs about 400 MB while decoding and up to three times as much for a TIFF. Also limits
   * images embedded in a PDF page, by the size their PDF dictionary declares. A JBIG2 image can
   * declare a larger page inside its own data, which pdf.js decodes up to about 50 000 × 50 000
   * pixels and roughly 250 MB more memory, whatever this limit is.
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

export { ThumbnailTooLargeError };

type Limits = Required<ThumbnailOptions>;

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
  if (kind === "pdf") {
    try {
      return (await renderPdfPage(bytes, 1, { ...limits, mimeType: "image/jpeg" })) as Thumbnail;
    } catch (error) {
      if (error instanceof Error && error.name === "PasswordException") return null;
      throw error;
    }
  }
  if (kind === "image") return renderImage(bytes, limits);
  return null;
}

/** Options for {@link renderPdfPage}. */
export interface PageRenderOptions {
  /** Longest side of the result in pixels; ignored when `scale` is given. */
  maxSize: number;
  /** Pixels per PDF point; 1 is 72 dpi. */
  scale?: number;
  /** JPEG quality 0..1. */
  quality: number;
  /** Largest image pdf.js decodes, in pixels. */
  maxPixels: number;
  mimeType: "image/jpeg" | "image/png";
  /** Password of an encrypted PDF. */
  password?: string;
}

/** A rendered page or image. */
export interface RenderedImage {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png";
  width: number;
  height: number;
}

/**
 * Renders one page of a PDF in Node.js on a white background, with the limits of
 * {@link renderThumbnail}.
 *
 * @param bytes - PDF file contents.
 * @param pageNumber - One-based page number.
 * @param options - Size, format and limits.
 * @returns The encoded page image.
 * @throws pdf.js' `PasswordException` when a password is needed or wrong, and errors for damaged
 *   files or a page number out of range.
 */
export async function renderPdfPage(
  bytes: Uint8Array,
  pageNumber: number,
  options: PageRenderOptions,
): Promise<RenderedImage> {
  const limits = options;
  // pdf.js takes over the buffer, so it gets a copy. No XFA: the file is untrusted.
  const task = getDocument({
    data: bytes.slice(),
    password: options.password,
    ...nodeDocumentOptions(limits.maxPixels),
  });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const scale = options.scale ?? limits.maxSize / Math.max(base.width, base.height);
    const shrinkTo = Math.max(1, Math.round(Math.max(base.width, base.height) * scale));
    // The canvas comes from pdf.js: a package manager can give pdf.js a copy of the canvas library
    // of its own, and canvases and paths of two copies crash the process when they meet.
    const factory = doc.canvasFactory as {
      create(w: number, h: number): { canvas: Canvas; context: SKRSContext2D };
    };
    // pdf.js draws every image through a canvas of the image's full size, about 8 bytes per image
    // pixel. A thumbnail needs far fewer pixels, so large images are made smaller as they arrive
    // from the parser. `objs.resolve` and `_renderPageChunk` are not documented: without them, or
    // when an update of pdf.js stops calling them, images are drawn at full size as before.
    // shortcut: the size depends on maxSize only, so a page that shows a small part of a large
    // image enlarged loses detail; upgrade by reading the scale from the drawing operators.
    const { objs } = page;
    const chunks = page as unknown as {
      _renderPageChunk?(chunk: OperatorChunk, state: unknown): void;
    };
    if (typeof objs?.resolve === "function" && typeof chunks._renderPageChunk === "function") {
      const resolve = objs.resolve.bind(objs);
      objs.resolve = (id, data) =>
        resolve(id, id.startsWith("img_") ? shrinkPdfImage(data as PdfImage, shrinkTo) : data);
      // Stencil masks wait for their drawing operators: the operator for a run of masks sizes its
      // canvas from its own arguments, which have to follow the smaller mask.
      const renderChunk = chunks._renderPageChunk.bind(page);
      const late = new Set<string>();
      chunks._renderPageChunk = (chunk, state) => {
        try {
          for (let i = 0; i < chunk.fnArray.length; i++) {
            const fn = chunk.fnArray[i];
            const first = chunk.argsArray[i]?.[0];
            const single =
              fn === OPS.paintImageMaskXObject || fn === OPS.paintImageMaskXObjectRepeat;
            const masks = fn === OPS.paintImageMaskXObjectGroup ? first : single ? [first] : [];
            for (const mask of masks as { data: unknown; width: number; height: number }[]) {
              const id = mask.data;
              if (typeof id !== "string") continue;
              // A mask that arrives after an operator that uses it keeps its size, as that operator
              // may already be drawn. So does a mask of the document, shared between pages.
              if (!objs.has(id)) late.add(id);
              if (late.has(id)) continue;
              const image = objs.get(id) as PdfImage | null;
              if (!image) continue;
              const small = shrinkPdfImage(image, shrinkTo, true);
              if (small !== image) {
                // As a bitmap the mask keeps the shades of gray that averaging gives it. pdf.js
                // closes bitmaps when it is done with the page.
                const { canvas, context } = factory.create(small!.width, small!.height);
                const pixels = context.createImageData(canvas.width, canvas.height);
                pixels.data.set(small!.data!);
                context.putImageData(pixels, 0, 0);
                const bitmap = Object.assign(canvas, { close() {} });
                Object.assign(image, {
                  data: null,
                  bitmap,
                  width: canvas.width,
                  height: canvas.height,
                });
              }
              mask.width = image.width;
              mask.height = image.height;
            }
          }
        } catch {
          // The mask at hand keeps its size. An error here would stop the rendering for ever.
        }
        renderChunk(chunk, state);
      };
    }
    const viewport = page.getViewport({ scale });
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
    return await encode(canvas, limits.quality, options.mimeType);
  } finally {
    await task.destroy();
  }
}

/** A part of the drawing operators of a page, as the parser of pdf.js sends them. */
interface OperatorChunk {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown[] | null>;
}

/** A decoded image as the parser of pdf.js hands it to its renderer. */
interface PdfImage {
  data?: Uint8Array | Uint8ClampedArray | null;
  width: number;
  height: number;
  kind?: number;
}

/**
 * Makes a decoded image of a PDF page smaller by averaging blocks of pixels. Each side is divided
 * by the largest whole number that keeps it at `maxSize` or more.
 *
 * @param stencil - The image is a stencil mask of 1 bit per pixel, 0 is paint. The result is
 *   black with the share of paint as its opacity.
 * @returns The smaller image, or the given one when both sides are below twice `maxSize`, when
 *   its format is not one of the three pixel formats of pdf.js, or when it cannot be read.
 */
function shrinkPdfImage(image: PdfImage | null, maxSize: number, stencil = false): PdfImage | null {
  try {
    if (!image?.data) return image;
    const { data, width, height, kind } = image;
    const kx = Math.max(1, Math.floor(width / maxSize));
    const ky = Math.max(1, Math.floor(height / maxSize));
    const gray = stencil || kind === ImageKind.GRAYSCALE_1BPP;
    const alpha = kind === ImageKind.RGBA_32BPP;
    const channels = alpha || stencil ? 4 : 3;
    const stride = gray ? (width + 7) >> 3 : width * channels;
    const known = gray || alpha || kind === ImageKind.RGB_24BPP;
    if (kx * ky < 2 || !known || data.length < stride * height) return image;
    // Fewer than kx pixel columns and ky rows at the right and bottom edge are left out, less
    // than one pixel of the result.
    const w = Math.floor(width / kx);
    const h = Math.floor(height / ky);
    const block = kx * ky;
    const out = new Uint8ClampedArray(w * h * channels);
    const sums = new Float64Array(w * 4);
    for (let y = 0; y < h; y++) {
      sums.fill(0);
      for (let sy = y * ky; sy < (y + 1) * ky; sy++) {
        let p = sy * stride;
        for (let x = 0, sx = 0; x < w; x++) {
          const o = x * 4;
          for (const end = sx + kx; sx < end; sx++, p += channels) {
            if (gray) {
              // One bit per pixel, 1 is white.
              sums[o] += (data[sy * stride + (sx >> 3)] >> (7 - (sx & 7))) & 1;
            } else {
              // Colours count by their opacity, so that transparent pixels do not tint the edges.
              const a = alpha ? data[p + 3] : 1;
              sums[o] += data[p] * a;
              sums[o + 1] += data[p + 1] * a;
              sums[o + 2] += data[p + 2] * a;
              sums[o + 3] += a;
            }
          }
        }
      }
      for (let x = 0, q = y * w * channels; x < w; x++, q += channels) {
        const o = x * 4;
        if (stencil) {
          out[q + 3] = 255 - (sums[o] * 255) / block;
        } else if (gray) {
          out[q] = out[q + 1] = out[q + 2] = (sums[o] * 255) / block;
        } else {
          const a = sums[o + 3] || 1;
          out[q] = sums[o] / a;
          out[q + 1] = sums[o + 1] / a;
          out[q + 2] = sums[o + 2] / a;
          if (alpha) out[q + 3] = sums[o + 3] / block;
        }
      }
    }
    const outKind = channels === 4 ? ImageKind.RGBA_32BPP : ImageKind.RGB_24BPP;
    return { ...image, data: out, width: w, height: h, kind: outKind };
  } catch {
    // An error here would leave pdf.js waiting for the image for ever.
    return image;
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
 * Decodes an image in Node.js into PNG or JPEG bytes the PDF export can embed, upright by the EXIF
 * orientation (except TIFF). PNG and upright JPEG files are kept byte for byte; JPEG and AVIF
 * photos become JPEG, everything else lossless PNG, as in the browser.
 *
 * @param bytes - Image file contents.
 * @param maxPixels - Largest image decoded, checked on the header.
 * @returns Bytes, MIME type and pixel size, or null for formats this decoder cannot read (HEIC,
 *   CMYK TIFF, DNG raw, an unreadable header).
 * @throws {ThumbnailTooLargeError} When the image is larger than `maxPixels`.
 */
export async function decodeImageForPdf(
  bytes: Uint8Array,
  maxPixels: number,
): Promise<RenderedImage | null> {
  const format = detectImageFormat(bytes);
  const declared = format && readImageSize(bytes, format);
  if (!format || !declared || format === "heic") return null;
  refuseAbove(maxPixels, declared.width * declared.height);
  const upright = format !== "jpeg" || readJpegOrientation(bytes) === 1;
  if ((format === "png" || format === "jpeg") && upright) {
    const mimeType = format === "png" ? "image/png" : "image/jpeg";
    return { bytes, mimeType, width: declared.width, height: declared.height };
  }
  const image =
    format === "tiff"
      ? decodeTiff(bytes, { maxPixels, maxSize: 0, quality: 0 })
      : await loadImage(bytes);
  if (!image) return null;
  const canvas = createCanvas(image.width, image.height);
  canvas.getContext("2d").drawImage(image, 0, 0);
  const photo = format === "jpeg" || format === "avif";
  return photo ? encode(canvas, 0.92, "image/jpeg") : encode(canvas, 1, "image/png");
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

async function encode(canvas: Canvas, quality: number): Promise<Thumbnail>;
async function encode(
  canvas: Canvas,
  quality: number,
  mimeType: RenderedImage["mimeType"],
): Promise<RenderedImage>;
async function encode(
  canvas: Canvas,
  quality: number,
  mimeType: RenderedImage["mimeType"] = "image/jpeg",
): Promise<RenderedImage> {
  const bytes =
    mimeType === "image/png"
      ? await canvas.encode("png")
      : await canvas.encode("jpeg", Math.round(quality * 100));
  return { bytes, mimeType, width: canvas.width, height: canvas.height };
}
