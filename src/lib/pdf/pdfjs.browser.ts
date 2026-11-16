import {
  GlobalWorkerOptions,
  getDocument,
  PasswordResponses,
  type PDFDocumentProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

// Relative to the page; hosts serving the assets elsewhere call setPdfjsAssetsUrl.
let assetsBaseUrl = "pdfjs/";

/**
 * Sets where pdf.js finds CMaps, standard fonts, ICC profiles and wasm decoders.
 * Hosts that serve the package from a CDN point this at their copy of `dist/lib/pdfjs/`.
 *
 * @param url - Base URL ending with a slash.
 */
export function setPdfjsAssetsUrl(url: string): void {
  assetsBaseUrl = url.endsWith("/") ? url : `${url}/`;
}

const tasks = new WeakMap<PDFDocumentProxy, { destroy(): Promise<void> }>();

/**
 * Releases a document opened with {@link openPdf} and its worker resources.
 * pdf.js 6 destroys documents through their loading task.
 *
 * @param doc - The document.
 */
export async function closePdf(doc: PDFDocumentProxy): Promise<void> {
  await tasks.get(doc)?.destroy();
  tasks.delete(doc);
}

/** Thrown when a PDF needs a password or the given password is wrong. */
export class PdfPasswordError extends Error {
  constructor(readonly incorrect: boolean) {
    super(incorrect ? "Incorrect password" : "Password required");
    this.name = "PdfPasswordError";
  }
}

/**
 * Opens a PDF with pdf.js.
 *
 * @param bytes - PDF file contents. pdf.js transfers the buffer, so a copy is passed.
 * @param password - Password for encrypted files.
 * @returns The pdf.js document.
 * @throws {PdfPasswordError} When a password is needed or wrong.
 */
export async function openPdf(bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  const task = getDocument({
    data: bytes.slice(),
    password,
    cMapUrl: `${assetsBaseUrl}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assetsBaseUrl}standard_fonts/`,
    wasmUrl: `${assetsBaseUrl}wasm/`,
    iccUrl: `${assetsBaseUrl}iccs/`,
    enableXfa: false,
  });
  // Without an onPassword handler pdf.js rejects with a PasswordException.
  try {
    const doc = await task.promise;
    tasks.set(doc, task);
    return doc;
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") {
      const code = (error as Error & { code?: number }).code;
      throw new PdfPasswordError(code === PasswordResponses.INCORRECT_PASSWORD);
    }
    throw error;
  }
}
