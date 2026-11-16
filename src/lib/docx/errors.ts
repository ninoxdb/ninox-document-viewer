/**
 * Reason a DOCX file could not be rendered.
 *
 * - `encrypted-or-legacy`: an OLE compound file. Password-protected DOCX files and legacy
 *   binary `.doc` files both use this container; neither can be rendered.
 * - `not-docx`: not a ZIP archive, or a ZIP archive without `word/document.xml`.
 * - `corrupt`: looks like a DOCX but parsing or rendering failed.
 * - `too-large`: the file or the sizes its archive declares exceed the limits.
 */
export type DocxRenderErrorCode = "encrypted-or-legacy" | "not-docx" | "corrupt" | "too-large";

/** Thrown by {@link renderDocx} when a file cannot be displayed. */
export class DocxRenderError extends Error {
  /** Machine-readable reason, suitable for choosing a user-facing message. */
  readonly code: DocxRenderErrorCode;

  /**
   * @param code - Machine-readable reason.
   * @param message - Developer-facing description.
   * @param options - Standard error options; pass the underlying `cause` when wrapping.
   */
  constructor(code: DocxRenderErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DocxRenderError";
    this.code = code;
  }
}

/**
 * Reason a rendered DOCX could not be exported to PDF.
 *
 * - `no-pages`: the page list was empty.
 * - `page-not-laid-out`: a page element has no size, usually because it is detached or hidden.
 * - `image-load-failed`: the browser refused to load the page snapshot (SVG) as an image.
 * - `canvas-tainted`: the browser blocked reading pixels back from the canvas.
 * - `canvas-failed`: canvas allocation or encoding failed, typically from memory limits.
 * - `pdf-failed`: building the PDF from the page images failed.
 */
export type DocxExportErrorCode =
  | "no-pages"
  | "page-not-laid-out"
  | "image-load-failed"
  | "canvas-tainted"
  | "canvas-failed"
  | "pdf-failed";

/** Thrown by {@link docxPagesToPdf} when a PDF cannot be produced. */
export class DocxExportError extends Error {
  /** Machine-readable reason, suitable for choosing a user-facing message. */
  readonly code: DocxExportErrorCode;

  /**
   * @param code - Machine-readable reason.
   * @param message - Developer-facing description.
   * @param options - Standard error options; pass the underlying `cause` when wrapping.
   */
  constructor(code: DocxExportErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DocxExportError";
    this.code = code;
  }
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * Normalises anything thrown while parsing or rendering a DOCX into a {@link DocxRenderError}.
 *
 * @param cause - The thrown value.
 * @returns `cause` itself if it already is a `DocxRenderError`, otherwise a `corrupt` error
 *   wrapping it.
 */
export function toDocxRenderError(cause: unknown): DocxRenderError {
  if (cause instanceof DocxRenderError) return cause;
  return new DocxRenderError("corrupt", `The document could not be read: ${describe(cause)}`, {
    cause,
  });
}

/**
 * Normalises anything thrown while exporting a rendered DOCX into a {@link DocxExportError}.
 *
 * A `SecurityError` DOMException means the browser tainted the canvas; everything else
 * unknown is reported as `canvas-failed`.
 *
 * @param cause - The thrown value.
 * @returns `cause` itself if it already is a `DocxExportError`, otherwise a wrapping error.
 */
export function toDocxExportError(cause: unknown): DocxExportError {
  if (cause instanceof DocxExportError) return cause;
  if (cause instanceof DOMException && cause.name === "SecurityError") {
    return new DocxExportError(
      "canvas-tainted",
      "The browser blocked reading the rendered page (tainted canvas).",
      { cause },
    );
  }
  return new DocxExportError("canvas-failed", `Rasterising a page failed: ${describe(cause)}`, {
    cause,
  });
}
