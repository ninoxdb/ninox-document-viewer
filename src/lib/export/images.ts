import type { PDFDocument, PDFImage } from "@cantoo/pdf-lib";
import UPNG from "@cantoo/pdf-lib/upng";

/** Raster formats pdf-lib can embed. */
export type ImageFormat = "png" | "jpeg";

/**
 * Detects PNG or JPEG data from its signature.
 *
 * @param bytes - Image file bytes.
 * @returns The format, or `undefined` for anything else.
 */
export function detectImageFormat(bytes: Uint8Array): ImageFormat | undefined {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return undefined;
}

/**
 * Tells whether a JPEG stores CMYK (or YCCK) data, which PDF/A forbids next to an RGB output
 * intent.
 *
 * @param bytes - JPEG file bytes.
 * @returns True when the frame header declares four components.
 */
export function isCmykJpeg(bytes: Uint8Array): boolean {
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return false;
    const marker = bytes[at + 1];
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the component count.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return bytes[at + 9] === 4;
    }
    at += 2 + length;
  }
  return false;
}

/**
 * Decodes a base64 `data:` URL.
 *
 * @param dataUrl - URL such as `data:image/png;base64,iVBOR...`.
 * @returns The decoded bytes, or `undefined` when the URL is not base64 data.
 */
export function decodeDataUrl(dataUrl: string): Uint8Array | undefined {
  const match = /^data:[^,]*;base64,(.*)$/s.exec(dataUrl);
  if (!match) return undefined;
  try {
    const binary = atob(match[1].replace(/\s/g, ""));
    return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  } catch {
    // atob throws on malformed base64; callers report the image as unsupported.
    return undefined;
  }
}

/**
 * Removes the alpha channel of a PNG by compositing it onto white.
 *
 * PDF/A-1 forbids soft masks, and pdf-lib turns any PNG alpha into one.
 *
 * @param bytes - PNG file bytes.
 * @returns PNG bytes without transparency.
 */
export function flattenPngAlpha(bytes: Uint8Array): Uint8Array {
  const image = UPNG.decode(bytes.slice().buffer);
  const rgba = new Uint8Array(UPNG.toRGBA8(image)[0]);
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3] / 255;
    for (let c = 0; c < 3; c++) {
      rgba[i + c] = Math.round(rgba[i + c] * alpha + 255 * (1 - alpha));
    }
    rgba[i + 3] = 255;
  }
  return new Uint8Array(UPNG.encode([rgba.buffer], image.width, image.height, 0));
}

/**
 * Embeds a PNG or JPEG.
 *
 * @param doc - Output document.
 * @param bytes - Image file bytes.
 * @param opaque - Composite transparency onto white (PDF/A-1).
 * @returns The embedded image, or `undefined` for unsupported formats.
 */
export async function embedImage(
  doc: PDFDocument,
  bytes: Uint8Array,
  opaque: boolean,
): Promise<PDFImage | undefined> {
  const format = detectImageFormat(bytes);
  if (format === "jpeg") return doc.embedJpg(bytes);
  if (format === "png") return doc.embedPng(opaque ? flattenPngAlpha(bytes) : bytes);
  return undefined;
}
