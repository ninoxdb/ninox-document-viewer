import { classifyOoxmlContainer } from "../ooxml/container";
import { XlsxRenderError } from "./errors";

/**
 * What a byte buffer looks like from the XLSX viewer's point of view.
 *
 * - `xlsx`: a ZIP archive containing `xl/workbook.xml`.
 * - `ole`: an OLE compound file (encrypted XLSX or legacy `.xls`).
 * - `zip`: a ZIP archive that is not a workbook (e.g. DOCX, ODS, XLSB).
 * - `unknown`: anything else.
 */
export type XlsxContainerKind = "xlsx" | "ole" | "zip" | "unknown";

/**
 * Classifies a file by its container format without decompressing anything.
 *
 * @param bytes - The complete file contents.
 * @returns The detected {@link XlsxContainerKind}.
 */
export function classifyXlsx(bytes: ArrayBuffer | Uint8Array): XlsxContainerKind {
  const kind = classifyOoxmlContainer(bytes, "xl/workbook.xml");
  return kind === "match" ? "xlsx" : kind;
}

/**
 * Checks whether bytes are an XLSX (or XLSM/XLTX) file: ZIP magic plus an `xl/workbook.xml`
 * entry.
 *
 * @param bytes - The complete file contents.
 * @returns `true` if the file can be passed to `renderXlsx`.
 */
export function isXlsx(bytes: ArrayBuffer | Uint8Array): boolean {
  return classifyXlsx(bytes) === "xlsx";
}

/**
 * Throws unless the bytes are a renderable XLSX.
 *
 * @param bytes - The complete file contents.
 * @throws {XlsxRenderError} `encrypted-or-legacy` for OLE files, `not-xlsx` for anything else
 *   that is not an XLSX.
 */
export function assertXlsx(bytes: ArrayBuffer | Uint8Array): void {
  const kind = classifyXlsx(bytes);
  if (kind === "ole") {
    throw new XlsxRenderError(
      "encrypted-or-legacy",
      "The file is password-protected or a legacy .xls file; only unencrypted .xlsx is supported.",
    );
  }
  if (kind !== "xlsx") {
    throw new XlsxRenderError("not-xlsx", "The file is not an Excel (.xlsx) workbook.");
  }
}
