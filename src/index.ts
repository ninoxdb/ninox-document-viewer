// A reference, not an import: hosts must see the `*?url` types without a runtime import.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./assets.d.ts" />
/**
 * NxDocViewer — browser-only PDF, image, DOCX, PPTX, XLSX and text viewer and editor.
 *
 * React hosts render {@link NxDocViewer}; other frameworks use {@link mountViewer}.
 */
export { NxDocViewer } from "./components/NxDocViewer/NxDocViewer";
export type {
  DocumentInfo,
  NxDocViewerHandle,
  NxDocViewerProps,
  VersionContent,
  VersionEntry,
  VersioningHost,
} from "./components/NxDocViewer/NxDocViewer";
export { mountViewer, type MountedViewer } from "./mount";
export { parseXfdf, XfdfParseError, type XfdfImport } from "./lib/xfdf/parseXfdf";
export { serializeXfdf } from "./lib/xfdf/serializeXfdf";
export {
  buildPdf,
  ExportError,
  type ExportWarning,
  type FontProvider,
  type FontSubset,
} from "./lib/export";
export { createMemoryStore, createIndexedDbStore, type KeyValueStore } from "./lib/storage/kvStore";
export type { PlatformAdapter, PrintJob } from "./lib/platform/types";
export { browserPlatform } from "./lib/platform/browserPlatform.browser";
export { hostLocaleFor } from "./lib/i18n/locales";
export { setPdfjsAssetsUrl } from "./lib/pdf/pdfjs.browser";
export type * from "./lib/model/types";
