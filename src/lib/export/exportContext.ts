import type { PDFDocument } from "@cantoo/pdf-lib";
import type { DocumentModel, PdfExportOptions } from "../model/types";
import type { OutputPage } from "./assemble";
import type { FontRegistry } from "./fontRegistry";
import type { WarningSink } from "./types";

/** PDF/A part targeted by the export, or `undefined` for plain PDF. */
export type PdfaPart = 1 | 2 | 3 | undefined;

/** State shared by the export steps after the pages are assembled. */
export interface ExportContext {
  doc: PDFDocument;
  model: DocumentModel;
  options: PdfExportOptions;
  pdfaPart: PdfaPart;
  fonts: FontRegistry;
  warn: WarningSink;
  outputPages: OutputPage[];
  /** First output occurrence of each model page id. */
  pageById: ReadonlyMap<string, OutputPage>;
}

/**
 * Maps a PDF version option to its PDF/A part.
 *
 * @param version - Export version option.
 * @returns 1, 2 or 3 for PDF/A flavours, otherwise `undefined`.
 */
export function pdfaPartOf(version: PdfExportOptions["version"]): PdfaPart {
  switch (version) {
    case "PDF/A-1b":
      return 1;
    case "PDF/A-2b":
      return 2;
    case "PDF/A-3b":
      return 3;
    default:
      return undefined;
  }
}

/**
 * Indexes output pages by model page id, keeping the first occurrence.
 *
 * @param outputPages - Output pages in order.
 * @returns Map from model page id to output page.
 */
export function indexPages(outputPages: readonly OutputPage[]): Map<string, OutputPage> {
  const byId = new Map<string, OutputPage>();
  for (const page of outputPages) {
    if (!byId.has(page.model.id)) byId.set(page.model.id, page);
  }
  return byId;
}

/**
 * Finds the output index of an output page, for warnings.
 *
 * @param ctx - Export context.
 * @param page - Output page.
 * @returns Zero-based index in the output.
 */
export function outputIndexOf(ctx: ExportContext, page: OutputPage): number {
  return ctx.outputPages.indexOf(page);
}
