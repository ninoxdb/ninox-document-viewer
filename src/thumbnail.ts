/**
 * Node.js entry: thumbnails of PDFs and images without a browser.
 *
 * Kept apart from the viewer entry so that servers load neither React nor the viewer.
 */
export {
  renderThumbnail,
  ThumbnailTooLargeError,
  type Thumbnail,
  type ThumbnailOptions,
} from "./lib/thumbnail/renderThumbnail";
