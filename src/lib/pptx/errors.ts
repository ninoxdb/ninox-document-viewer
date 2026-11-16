/**
 * Reason a PPTX file could not be rendered.
 *
 * - `encrypted-or-legacy`: an OLE compound file. Password-protected PPTX files and legacy
 *   binary `.ppt` files both use this container; neither can be rendered.
 * - `not-pptx`: not a ZIP archive, or a ZIP archive without `ppt/presentation.xml`.
 * - `corrupt`: looks like a PPTX but parsing or rendering failed.
 */
export type PptxRenderErrorCode = "encrypted-or-legacy" | "not-pptx" | "corrupt";

/** Thrown by `renderPptx` when a presentation cannot be displayed. */
export class PptxRenderError extends Error {
  /** Machine-readable reason, suitable for choosing a user-facing message. */
  readonly code: PptxRenderErrorCode;

  /**
   * @param code - Machine-readable reason.
   * @param message - Developer-facing description.
   * @param options - Standard error options; pass the underlying `cause` when wrapping.
   */
  constructor(code: PptxRenderErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PptxRenderError";
    this.code = code;
  }
}

/**
 * Normalises anything thrown while parsing or rendering a PPTX into a {@link PptxRenderError}.
 *
 * @param cause - The thrown value.
 * @returns `cause` itself if it already is a `PptxRenderError`, otherwise a `corrupt` error
 *   wrapping it.
 */
export function toPptxRenderError(cause: unknown): PptxRenderError {
  if (cause instanceof PptxRenderError) return cause;
  const detail = cause instanceof Error ? cause.message : String(cause);
  return new PptxRenderError("corrupt", `The presentation could not be read: ${detail}`, {
    cause,
  });
}
