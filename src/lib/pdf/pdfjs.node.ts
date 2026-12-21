import { fileURLToPath } from "node:url";
import {
  getDocument,
  PasswordResponses,
  type PDFDocumentProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { passwordError } from "./errors";

// The folder of the pdf.js that the import above loads, wherever the package manager put it. It
// reads from there, as file paths that must end in a slash, only the font, character map and
// image decoder files a document needs.
export const PDFJS_DIR = fileURLToPath(
  new URL("../../", import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs")),
);

/** pdf.js options for Node.js: the asset folders of the installed `pdfjs-dist`, no XFA, glyph widths kept. */
export function nodeDocumentOptions(maxImageSize: number) {
  return {
    enableXfa: false,
    maxImageSize,
    // Without these, text in a standard font that the PDF does not embed is left to the fonts of
    // the machine, and is missing where there are none.
    standardFontDataUrl: `${PDFJS_DIR}standard_fonts/`,
    cMapUrl: `${PDFJS_DIR}cmaps/`,
    // pdf.js decodes JBIG2, CCITT fax and JPEG 2000 images only with these files. Without them it
    // skips such images, for example the text layer of many scanned PDFs.
    wasmUrl: `${PDFJS_DIR}wasm/`,
    verbosity: 0,
    // Keeps the glyph widths of loaded fonts, for exact text positions (headless core search).
    fontExtraProperties: true,
  };
}

const tasks = new WeakMap<PDFDocumentProxy, { destroy(): Promise<void> }>();

/**
 * Opens a PDF with pdf.js in Node.js (no worker thread; pdf.js parses on the calling thread).
 *
 * @param bytes - PDF file contents; pdf.js gets a copy.
 * @param password - Password for encrypted files.
 * @param maxImageSize - Largest image pdf.js decodes, in pixels.
 * @returns The pdf.js document.
 * @throws {PdfPasswordError} When a password is needed or wrong.
 */
export async function openPdfNode(
  bytes: Uint8Array,
  password?: string,
  maxImageSize = 100_000_000,
): Promise<PDFDocumentProxy> {
  const task = getDocument({ data: bytes.slice(), password, ...nodeDocumentOptions(maxImageSize) });
  try {
    const doc = await task.promise;
    tasks.set(doc, task);
    return doc;
  } catch (error) {
    await task.destroy();
    throw passwordError(error, PasswordResponses.INCORRECT_PASSWORD);
  }
}

/**
 * Releases a document opened with {@link openPdfNode}.
 *
 * @param doc - The document.
 */
export async function closePdfNode(doc: PDFDocumentProxy): Promise<void> {
  await tasks.get(doc)?.destroy();
  tasks.delete(doc);
}
