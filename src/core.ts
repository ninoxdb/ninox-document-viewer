/**
 * Node.js entry: the viewer's document logic without a browser, for PDF and images, and read-only
 * text of DOCX, PPTX and XLSX files.
 *
 * A host builds its own server-side tools on it (for example tools that AI agents call): open a
 * file, read its text, annotate, comment, fill forms, render pages, and write XFDF or a PDF with
 * the same results the viewer gives a user. Storage, versions and permissions stay with the host.
 * See `docs/adr/0018-headless-core.md`.
 */
export {
  applyXfdf,
  attachFile,
  canEmbedAnnotations,
  CoreDocument,
  DEFAULT_MAX_MATCHES,
  exportImage,
  exportPdf,
  insertFile,
  openDocument,
  renderPage,
  signatures,
  toXfdf,
  type ApplyXfdfOptions,
  type CoreSearchMatch,
  type CoreSearchOptions,
  type CoreSearchResult,
  type DocumentSignatures,
  type HandwrittenSignature,
  type ParsedSigningLine,
  type SignaturesOptions,
  type ExportPdfOptions,
  type OpenDocumentOptions,
  type RenderPageOptions,
  type XfdfApplied,
} from "./lib/core/document";
export { CoreError, type CoreErrorCode, type CoreWarning } from "./lib/core/errors";
export {
  DEFAULT_MAX_MATCHES,
  OfficeDocument,
  type OfficeSearchMatch,
  type OfficeSearchMatches,
  type OfficeSearchOptions,
} from "./lib/core/office/document";
export { DEFAULT_OFFICE_LIMITS, type OfficeLimits } from "./lib/core/office/zip";
export type {
  OfficeCell,
  OfficeFormat,
  OfficeSection,
  OfficeSectionKind,
} from "./lib/core/office/types";
export type { FormatLocale } from "./lib/xlsx/numberFormat";
export {
  diff,
  type Changed,
  type ListDiff,
  type ModelDiff,
  type ThreadReply,
} from "./lib/core/diff";
export type { OutlineNode, PageText, PdfEmbeddedFile, TextItemBox } from "./lib/core/pdfExtras";
export { quadsForRange } from "./lib/core/textGeometry";
export * as create from "./lib/core/factories";
export type { AnnotationInput, Authorship } from "./lib/core/factories";
export * as mutations from "./lib/core/mutations";
export { buildPdf, ExportError, type ExportWarning, type FontProvider } from "./lib/export";
export { nodeFontProvider } from "./lib/export/fonts.node";
export { ImageDecodeError } from "./lib/image/decodeError";
export { PdfPasswordError } from "./lib/pdf/errors";
export { layerChanges, type LayerGroup, type LayerNode, type SourceLayers } from "./lib/pdf/layers";
export type { SignatureInfo } from "./lib/pdf/signatureInfo";
export { isOwnedBy, type ViewerIdentity } from "./lib/annotations/ownership";
export { mentionsName } from "./lib/annotations/mentions";
export type { SearchMatch, SearchOptions } from "./lib/search";
export { DEFAULT_TOOL_STYLES, type ToolStyle } from "./lib/tools";
export { ThumbnailTooLargeError } from "./lib/thumbnail/errors";
export type { RenderedImage } from "./lib/thumbnail/renderThumbnail";
export { parseXfdf, XfdfParseError, type XfdfImport } from "./lib/xfdf/parseXfdf";
export { serializeXfdf } from "./lib/xfdf/serializeXfdf";
export type * from "./lib/model/types";
