import {
  decodePDFRawStream,
  PDFHeader,
  PDFName,
  PDFRawStream,
  PDFRef,
  type PDFDocument,
} from "@cantoo/pdf-lib";
import type { PdfExportOptions, PdfVersion } from "../model/types";

/** Producer and creator written into every export. */
export const PRODUCER = "NinoxDocumentViewer";

/**
 * Writes the document information dictionary: title, author, producer and dates. The original
 * creation date is kept when the source has one.
 *
 * @param doc - Output document.
 * @param options - Export options with title and author.
 * @param now - Time of the export.
 */
export function writeInfo(doc: PDFDocument, options: PdfExportOptions, now: Date): void {
  if (options.title.trim() !== "") doc.setTitle(options.title);
  if (options.author.trim() !== "") doc.setAuthor(options.author);
  doc.setProducer(PRODUCER);
  doc.setCreator(PRODUCER);
  if (!doc.getCreationDate()) doc.setCreationDate(now);
  doc.setModificationDate(now);
}

/**
 * Sets the header version for plain PDF output. PDF/A versions are set by the PDF/A conversion.
 *
 * @param doc - Output document.
 * @param version - Export version option.
 */
export function writeHeader(doc: PDFDocument, version: PdfVersion): void {
  const match = /^(\d)\.(\d)$/.exec(version);
  if (match) doc.context.header = PDFHeader.forVersion(Number(match[1]), Number(match[2]));
}

/**
 * Tells whether the file may use object streams: they need PDF 1.5 and PDF/A-1 forbids them.
 *
 * @param version - Export version option.
 * @returns True when object streams are allowed and worthwhile.
 */
export function usesObjectStreams(version: PdfVersion): boolean {
  return version !== "1.4" && version !== "PDF/A-1b";
}

const PDFAID_ATTRIBUTE = /\s*pdfaid:(?:part|conformance|amd|rev)\s*=\s*"[^"]*"/g;
const PDFAID_ELEMENT = /<pdfaid:(part|conformance|amd|rev)>[^<]*<\/pdfaid:\1>/g;

/**
 * Removes a PDF/A claim inherited from the source XMP when exporting plain PDF. The output can
 * contain things PDF/A forbids (transparency in 1-b, encryption, unchecked attachments), so the
 * claim would be false.
 *
 * @param doc - Output document.
 * @returns True when a claim was removed.
 */
export function dropPdfAClaim(doc: PDFDocument): boolean {
  const ref = doc.catalog.get(PDFName.of("Metadata"));
  if (!(ref instanceof PDFRef)) return false;
  const stream = doc.context.lookup(ref);
  if (!(stream instanceof PDFRawStream)) return false;
  let xml: string;
  try {
    xml = new TextDecoder().decode(decodePDFRawStream(stream).decode());
  } catch {
    // Undecodable metadata cannot carry a claim we could read either.
    return false;
  }
  if (!xml.includes("pdfaid:")) return false;
  const cleaned = xml.replace(PDFAID_ATTRIBUTE, "").replace(PDFAID_ELEMENT, "");
  doc.context.assign(ref, doc.context.stream(cleaned, { Type: "Metadata", Subtype: "XML" }));
  return true;
}
