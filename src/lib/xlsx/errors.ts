/**
 * Reason an XLSX file could not be rendered.
 *
 * - `encrypted-or-legacy`: an OLE compound file. Password-protected XLSX files and legacy
 *   binary `.xls` files both use this container; neither can be rendered.
 * - `not-xlsx`: not a ZIP archive, or a ZIP archive without `xl/workbook.xml` (e.g. `.xlsb`).
 * - `too-large`: the workbook exceeds the size the viewer renders in the browser.
 * - `corrupt`: looks like an XLSX but parsing failed.
 */
export type XlsxRenderErrorCode = "encrypted-or-legacy" | "not-xlsx" | "too-large" | "corrupt";

/** Thrown by `renderXlsx` and the XLSX parsers when a workbook cannot be displayed. */
export class XlsxRenderError extends Error {
  /** Machine-readable reason, suitable for choosing a user-facing message. */
  readonly code: XlsxRenderErrorCode;

  /**
   * @param code - Machine-readable reason.
   * @param message - Developer-facing description.
   * @param options - Standard error options; pass the underlying `cause` when wrapping.
   */
  constructor(code: XlsxRenderErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "XlsxRenderError";
    this.code = code;
  }
}

/**
 * Normalises anything thrown while parsing or rendering an XLSX into an {@link XlsxRenderError}.
 *
 * @param cause - The thrown value.
 * @returns `cause` itself if it already is an `XlsxRenderError`, otherwise a `corrupt` error
 *   wrapping it.
 */
export function toXlsxRenderError(cause: unknown): XlsxRenderError {
  if (cause instanceof XlsxRenderError) return cause;
  const detail = cause instanceof Error ? cause.message : String(cause);
  return new XlsxRenderError("corrupt", `The workbook could not be read: ${detail}`, { cause });
}
