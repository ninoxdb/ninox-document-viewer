import { getDocument, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Annotation data as pdf.js reports it; only the fields the tests read are typed. */
export interface PdfjsAnnotation {
  id: string;
  subtype: string;
  rect: number[];
  color: Uint8ClampedArray | null;
  contentsObj?: { str: string };
  titleObj?: { str: string };
  annotationFlags: number;
  fieldName?: string;
  fieldType?: string;
  fieldValue?: string | string[];
  buttonValue?: string;
  exportValue?: string;
  checkBox?: boolean;
  radioButton?: boolean;
  options?: { exportValue: string; displayValue: string }[];
  multiSelect?: boolean;
  combo?: boolean;
  readOnly?: boolean;
  required?: boolean;
  maxLen?: number;
  multiLine?: boolean;
  alternativeText?: string;
  hasAppearance?: boolean;
  inReplyTo?: string;
  replyType?: string;
  quadPoints?: Float32Array;
  inkLists?: Float32Array[];
  lineCoordinates?: number[];
  lineEndings?: string[];
  vertices?: Float32Array;
  name?: string;
  borderStyle?: { width: number; style: number; dashArray: number[] };
  [key: string]: unknown;
}

/**
 * Opens PDF bytes with pdf.js, the renderer the viewer uses.
 *
 * @param bytes - PDF bytes; copied because pdf.js detaches the buffer.
 * @param password - Password for encrypted files.
 * @returns The pdf.js document.
 */
export function openWithPdfjs(bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  return getDocument({ data: bytes.slice(), password, verbosity: 0 }).promise;
}

/**
 * Reads the annotations of one page.
 *
 * @param bytes - PDF bytes.
 * @param pageNumber - One-based page number.
 * @returns pdf.js annotation data.
 */
export async function annotationsOf(bytes: Uint8Array, pageNumber = 1): Promise<PdfjsAnnotation[]> {
  const doc = await openWithPdfjs(bytes);
  const page = await doc.getPage(pageNumber);
  return (await page.getAnnotations()) as PdfjsAnnotation[];
}

/** An embedded file as pdf.js reports it. */
export interface PdfjsAttachment {
  filename: string;
  description: string;
  content: Uint8Array | null;
}

/**
 * Reads the embedded files of a document, including their content.
 *
 * @param bytes - PDF bytes.
 * @returns Attachments in name tree order.
 */
export async function attachmentsOf(bytes: Uint8Array): Promise<PdfjsAttachment[]> {
  const doc = await openWithPdfjs(bytes);
  const attachments = (await doc.getAttachments()) ?? new Map();
  return Promise.all(
    [...attachments.entries()].map(async ([id, attachment]) => ({
      filename: attachment.filename,
      description: attachment.description,
      content: await doc.getAttachmentContent(id),
    })),
  );
}
