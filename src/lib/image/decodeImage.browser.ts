import type { ImageFormat } from "../fileType";
import { readJpegOrientation } from "./exif";

/** An image ready to be shown and embedded into a PDF. */
export interface DecodedImage {
  bytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg";
  width: number;
  height: number;
}

/** Thrown when the browser can't decode an image format (typically HEIC outside Safari). */
export class ImageDecodeError extends Error {
  constructor(readonly format: ImageFormat) {
    super(`Cannot decode ${format} image`);
    this.name = "ImageDecodeError";
  }
}

async function canvasToBytes(canvas: HTMLCanvasElement, type: string, quality?: number) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error("Image encoding failed");
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Decodes any browser-supported image into PNG or JPEG bytes, upright.
 * PNG and upright JPEG files are kept byte-for-byte to avoid quality loss.
 *
 * @param bytes - File contents.
 * @param format - Detected format.
 * @returns Bytes, MIME type and pixel size.
 * @throws {ImageDecodeError} When the browser can't decode the format.
 */
export async function decodeImage(bytes: Uint8Array, format: ImageFormat): Promise<DecodedImage> {
  const mime = format === "jpeg" ? "image/jpeg" : `image/${format}`;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
  } catch {
    throw new ImageDecodeError(format);
  }
  const { width, height } = bitmap;
  const upright = format !== "jpeg" || readJpegOrientation(bytes) === 1;
  if ((format === "png" || format === "jpeg") && upright) {
    bitmap.close();
    return { bytes, mimeType: mime as DecodedImage["mimeType"], width, height };
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  // Photos stay JPEG (small); everything else becomes lossless PNG.
  const photo = format === "jpeg" || format === "heic" || format === "avif";
  return photo
    ? {
        bytes: await canvasToBytes(canvas, "image/jpeg", 0.92),
        mimeType: "image/jpeg",
        width,
        height,
      }
    : { bytes: await canvasToBytes(canvas, "image/png"), mimeType: "image/png", width, height };
}
