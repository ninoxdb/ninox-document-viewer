// A reference, not an import: hosts must see the `*?url` types without a runtime import.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./assets.d.ts" />
/**
 * NinoxDocumentViewer — browser-only PDF, image, DOCX, PPTX, XLSX and text viewer and editor.
 *
 * React hosts render {@link NinoxDocumentViewer}; other frameworks use {@link mountViewer}.
 */
export { NinoxDocumentViewer } from "./components/NinoxDocumentViewer/NinoxDocumentViewer";
export type {
  DocumentInfo,
  NinoxDocumentViewerHandle,
  NinoxDocumentViewerProps,
  VersionContent,
  VersionEntry,
  VersioningHost,
} from "./components/NinoxDocumentViewer/NinoxDocumentViewer";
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
