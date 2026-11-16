import type { FontFamily } from "../model/types";
import type { FontSubset } from "./fontFiles";

/**
 * Supplies font programs for text the exporter draws itself (free text, stamps, form fields).
 *
 * The exporter never uses the PDF standard 14 fonts, so the output looks the same everywhere and
 * stays valid PDF/A. Implementations return TrueType, OpenType or WOFF 1.0 bytes.
 */
export interface FontProvider {
  /**
   * Loads the font file for a style.
   *
   * @param family - Logical family from the model.
   * @param bold - Bold weight requested.
   * @param italic - Italic style requested. A provider without an italic face may return the
   *   upright face; the exporter slants it itself (see `fontFileFor`).
   * @param subset - Unicode subset; `"latin"` when omitted. Only requested for text that needs it.
   * @returns The font file bytes.
   */
  load(
    family: FontFamily,
    bold: boolean,
    italic: boolean,
    subset?: FontSubset,
  ): Promise<Uint8Array>;
}

/** A recoverable problem found while exporting. The export still produced a file. */
export interface ExportWarning {
  /** Stable machine-readable code, e.g. `PDFA_TRANSPARENCY`. */
  code: string;
  /** English description for logs and developer tooling. */
  message: string;
  /** Zero-based index into the *output* pages, when the problem is tied to a page. */
  pageIndex?: number;
}

/** An export that cannot produce a file. `code` identifies the cause for the UI. */
export class ExportError extends Error {
  /** Stable machine-readable code, e.g. `PDFA_ENCRYPTION` or `SOURCE_PASSWORD`. */
  readonly code: string;

  /**
   * @param code - Stable machine-readable code.
   * @param message - English description.
   */
  constructor(code: string, message: string) {
    super(message);
    this.name = "ExportError";
    this.code = code;
  }
}

/** Collects warnings during one export run. */
export type WarningSink = (warning: ExportWarning) => void;
