export { classifyDocx, isDocx, type DocxContainerKind } from "./detect";
export {
  DocxExportError,
  DocxRenderError,
  type DocxExportErrorCode,
  type DocxRenderErrorCode,
} from "./errors";
export {
  DEFAULT_DOCX_CLASS_PREFIX,
  renderDocx,
  type DocxPage,
  type DocxRenderResult,
  type RenderDocxOptions,
} from "./renderDocx";
export { docxPagesToPdf, type DocxPdfOptions } from "./docxToPdf";
export type { PageImageFormat, PageRasterizer, PdfPageImage, RasterizeOptions } from "./types";
