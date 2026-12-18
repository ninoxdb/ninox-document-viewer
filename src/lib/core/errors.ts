/** A recoverable problem the core reports instead of logging it. */
export interface CoreWarning {
  /** Stable identifier, e.g. `ANNOTATION_DETAILS`. */
  code: string;
  /** Human-readable description (English). */
  message: string;
  /** The underlying error, if any. */
  cause?: unknown;
}

/** Codes of {@link CoreError}. */
export type CoreErrorCode =
  /** The bytes are neither a PDF, a supported image nor a DOCX, PPTX or XLSX file. */
  | "UNSUPPORTED_FILE"
  /** A page index is outside the document. */
  | "PAGE_OUT_OF_RANGE"
  /** A strict export produced warnings; see {@link CoreError.warnings}. */
  | "EXPORT_WARNINGS"
  /** The operation needs the optional dependency `@napi-rs/canvas`, which is not installed. */
  | "CANVAS_MISSING"
  /** The operation needs a different document kind (e.g. an image raster of a PDF). */
  | "WRONG_KIND"
  /** A factory or `mutations.addReply` got no `author` or `authorId`. */
  | "AUTHOR_REQUIRED"
  /**
   * A core mutation or `applyXfdf` would create a handwritten signature or a signing line, or a
   * mutation would change one (owner decision: signing is the user's act in the viewer).
   */
  | "SIGNATURE_NOT_ALLOWED"
  /**
   * An encrypted PDF keeps its own protection in every export; a different `protection` was
   * asked for (the viewer's export dialog refuses it the same way).
   */
  | "PROTECTION_LOCKED"
  /**
   * The viewer's host save (`exportBurnedIn()`, "Flatten annotations…") does not draw into a
   * protected PDF (LC10, security S1). The core's `exportPdf` keeps the protection instead.
   */
  | "PROTECTED_PDF"
  /** The document was closed. */
  | "CLOSED"
  /** An Office document is read-only: it has no model, and nothing can be changed or exported. */
  | "READ_ONLY"
  /**
   * An Office file exceeds a limit: file size, entry count, uncompressed size, compression ratio
   * or XML nesting depth (`OpenDocumentOptions.officeLimits`).
   */
  | "LIMIT_EXCEEDED"
  /** An Office file's ZIP structure or XML is broken, or a required part is missing. */
  | "DAMAGED_FILE";

/**
 * Error thrown by the headless core. Other typed errors pass through unchanged:
 * `PdfPasswordError`, `XfdfParseError`, `ExportError`, `ImageDecodeError`, `ThumbnailTooLargeError`,
 * and pdf.js' `InvalidPDFException` for a damaged PDF (check `error.name`).
 */
export class CoreError extends Error {
  /**
   * @param code - What went wrong.
   * @param message - Description.
   * @param warnings - Export warnings for `EXPORT_WARNINGS`.
   */
  constructor(
    readonly code: CoreErrorCode,
    message: string,
    readonly warnings: readonly { message: string }[] = [],
  ) {
    super(message);
    this.name = "CoreError";
  }
}
