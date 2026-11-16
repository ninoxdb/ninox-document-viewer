import { classifyOoxmlContainer } from "../ooxml/container";
import { PptxRenderError } from "./errors";

/**
 * What a byte buffer looks like from the PPTX viewer's point of view.
 *
 * - `pptx`: a ZIP archive containing `ppt/presentation.xml`.
 * - `ole`: an OLE compound file (encrypted PPTX or legacy `.ppt`).
 * - `zip`: a ZIP archive that is not a presentation (e.g. DOCX, ODP).
 * - `unknown`: anything else.
 */
export type PptxContainerKind = "pptx" | "ole" | "zip" | "unknown";

/**
 * Classifies a file by its container format without decompressing anything.
 *
 * @param bytes - The complete file contents.
 * @returns The detected {@link PptxContainerKind}.
 */
export function classifyPptx(bytes: ArrayBuffer | Uint8Array): PptxContainerKind {
  const kind = classifyOoxmlContainer(bytes, "ppt/presentation.xml");
  return kind === "match" ? "pptx" : kind;
}

/**
 * Checks whether bytes are a PPTX (or PPTM/PPSX) file: ZIP magic plus a `ppt/presentation.xml`
 * entry.
 *
 * @param bytes - The complete file contents.
 * @returns `true` if the file can be passed to `renderPptx`.
 */
export function isPptx(bytes: ArrayBuffer | Uint8Array): boolean {
  return classifyPptx(bytes) === "pptx";
}

/**
 * Throws unless the bytes are a renderable PPTX.
 *
 * @param bytes - The complete file contents.
 * @throws {PptxRenderError} `encrypted-or-legacy` for OLE files, `not-pptx` for anything else
 *   that is not a PPTX.
 */
export function assertPptx(bytes: ArrayBuffer | Uint8Array): void {
  const kind = classifyPptx(bytes);
  if (kind === "ole") {
    throw new PptxRenderError(
      "encrypted-or-legacy",
      "The file is password-protected or a legacy .ppt file; only unencrypted .pptx is supported.",
    );
  }
  if (kind !== "pptx") {
    throw new PptxRenderError("not-pptx", "The file is not a PowerPoint (.pptx) presentation.");
  }
}
