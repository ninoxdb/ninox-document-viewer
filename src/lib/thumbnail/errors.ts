/** Thrown when an image declares more pixels than the `maxPixels` limit. */
export class ThumbnailTooLargeError extends Error {
  constructor(
    readonly pixels: number,
    readonly maxPixels: number,
  ) {
    super(`Image has ${pixels} pixels, more than the allowed ${maxPixels}`);
    this.name = "ThumbnailTooLargeError";
  }
}
