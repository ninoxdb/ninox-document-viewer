import type { ImageFormat } from "../fileType";

/** Thrown when an image format cannot be decoded here (typically HEIC outside Safari). */
export class ImageDecodeError extends Error {
  constructor(readonly format: ImageFormat) {
    super(`Cannot decode ${format} image`);
    this.name = "ImageDecodeError";
  }
}
