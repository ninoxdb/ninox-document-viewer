import { classifyOoxmlContainer } from "../ooxml/container";

/**
 * What a byte buffer looks like from the DOCX viewer's point of view.
 *
 * - `docx`: a ZIP archive containing `word/document.xml`.
 * - `ole`: an OLE compound file (encrypted DOCX or legacy `.doc`).
 * - `zip`: a ZIP archive that is not a Word document (e.g. XLSX, ODT).
 * - `unknown`: anything else.
 */
export type DocxContainerKind = "docx" | "ole" | "zip" | "unknown";

/**
 * Classifies a file by its container format without decompressing anything.
 *
 * @param bytes - The complete file contents.
 * @returns The detected {@link DocxContainerKind}.
 * @example
 * ```ts
 * if (classifyDocx(bytes) === "ole") showMessage("Password-protected or legacy .doc file");
 * ```
 */
export function classifyDocx(bytes: ArrayBuffer | Uint8Array): DocxContainerKind {
  const kind = classifyOoxmlContainer(bytes, "word/document.xml");
  return kind === "match" ? "docx" : kind;
}

/**
 * Checks whether bytes are a DOCX (or DOCM/DOTX) file: ZIP magic plus a `word/document.xml` entry.
 *
 * @param bytes - The complete file contents.
 * @returns `true` if the file can be passed to {@link renderDocx}.
 */
export function isDocx(bytes: ArrayBuffer | Uint8Array): boolean {
  return classifyDocx(bytes) === "docx";
}
