/**
 * Node-side checks for files the viewer downloads. Downloads are read into memory and opened with
 * pdf.js (the engine the viewer itself renders with) and pdf-lib.
 */
import { readFile } from "node:fs/promises";
import type { Download } from "@playwright/test";
import { getDocument, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Reads a finished download into memory. */
export async function readDownload(download: Download): Promise<Uint8Array> {
  const path = await download.path();
  return new Uint8Array(await readFile(path));
}

/** Thrown by {@link openPdf} when the file needs a password that was not given or is wrong. */
export class PasswordRequiredError extends Error {}

/**
 * Opens PDF bytes with pdf.js.
 *
 * @param bytes - PDF file; copied because pdf.js detaches the buffer.
 * @param password - Password for encrypted files.
 * @throws {PasswordRequiredError} When the file is encrypted and the password is missing or wrong.
 */
export async function openPdf(
  bytes: Uint8Array,
  password?: string,
): Promise<{ doc: PDFDocumentProxy; close: () => Promise<void> }> {
  const task = getDocument({ data: bytes.slice(), password, verbosity: 0 });
  try {
    return { doc: await task.promise, close: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    if (error instanceof Error && error.name === "PasswordException")
      throw new PasswordRequiredError(error.message);
    throw error;
  }
}

/** Annotation as reported by pdf.js; only the fields the specs read. */
export interface PdfAnnotationInfo {
  subtype: string;
  contents: string;
  fieldName?: string;
  fieldType?: string;
  fieldValue?: unknown;
  checkBox?: boolean;
  radioButton?: boolean;
  buttonValue?: string;
  exportValue?: string;
  inReplyTo?: string;
}

/** Summary of a PDF file. */
export interface PdfSummary {
  /** Version from the `%PDF-x.y` header. */
  headerVersion: string;
  pageCount: number;
  /** `/Rotate` per page in degrees. */
  rotations: number[];
  /** Page sizes in points, after rotation. */
  sizes: Array<{ width: number; height: number }>;
  /** Annotations per page (index 0 = first page). */
  annotations: PdfAnnotationInfo[][];
  /** Extracted text per page. */
  text: string[];
  /** Embedded files by file name with their content. */
  attachments: Record<string, Uint8Array>;
  /** Form field values by field name as pdf.js reads them; `undefined` for empty or "Off". */
  fieldValues: Record<string, unknown>;
  /** `pdfaid:part` and `pdfaid:conformance` from the XMP metadata, if any. */
  pdfa: { part: string | null; conformance: string | null };
  /** pdf.js permission flags, or null when the file sets no restrictions. */
  permissions: number[] | null;
}

function headerVersion(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 16));
  return /%PDF-(\d\.\d)/.exec(head)?.[1] ?? "";
}

/**
 * Reads everything the specs assert on from a PDF.
 *
 * @param bytes - PDF file.
 * @param password - Password for encrypted files.
 */
export async function inspectPdf(bytes: Uint8Array, password?: string): Promise<PdfSummary> {
  const { doc, close } = await openPdf(bytes, password);
  try {
    const rotations: number[] = [];
    const sizes: PdfSummary["sizes"] = [];
    const annotations: PdfAnnotationInfo[][] = [];
    const text: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      rotations.push(page.rotate);
      const viewport = page.getViewport({ scale: 1 });
      sizes.push({ width: Math.round(viewport.width), height: Math.round(viewport.height) });
      const items = (await page.getAnnotations()) as Array<Record<string, unknown>>;
      annotations.push(
        items.map((item) => ({
          subtype: String(item.subtype),
          contents: String((item.contentsObj as { str?: string } | undefined)?.str ?? ""),
          fieldName: item.fieldName as string | undefined,
          fieldType: item.fieldType as string | undefined,
          fieldValue: item.fieldValue,
          checkBox: item.checkBox as boolean | undefined,
          radioButton: item.radioButton as boolean | undefined,
          buttonValue: item.buttonValue as string | undefined,
          exportValue: item.exportValue as string | undefined,
          inReplyTo: item.inReplyTo as string | undefined,
        })),
      );
      const content = await page.getTextContent();
      text.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
    }
    const attachments: Record<string, Uint8Array> = {};
    for (const [id, a] of (await doc.getAttachments()) ?? []) {
      const content = a.content ?? (await doc.getAttachmentContent(id));
      if (content) attachments[a.filename] = content;
    }
    // Field values as the widgets report them (getFieldObjects() is empty without scripting support).
    const fieldValues: Record<string, unknown> = {};
    for (const widget of annotations.flat()) {
      if (widget.subtype !== "Widget" || !widget.fieldName) continue;
      const value = widget.fieldValue;
      const empty = value === null || value === undefined || value === "Off";
      if (
        !(widget.fieldName in fieldValues) ||
        (!empty && fieldValues[widget.fieldName] === undefined)
      ) {
        fieldValues[widget.fieldName] = empty ? undefined : value;
      }
    }
    const meta = await doc.getMetadata();
    const xmp = meta.metadata as { get(name: string): string | null } | null;
    return {
      headerVersion: headerVersion(bytes),
      pageCount: doc.numPages,
      rotations,
      sizes,
      annotations,
      text,
      attachments,
      fieldValues,
      pdfa: {
        part: xmp?.get("pdfaid:part") ?? null,
        conformance: xmp?.get("pdfaid:conformance") ?? null,
      },
      permissions: await doc.getPermissions().then((flags) => (flags ? [...flags] : null)),
    };
  } finally {
    await close();
  }
}

/** Subtypes of all annotations of a summary, excluding form widgets and popups. */
export function markupSubtypes(summary: PdfSummary): string[] {
  return summary.annotations
    .flat()
    .map((a) => a.subtype)
    .filter((s) => s !== "Widget" && s !== "Popup" && s !== "Link")
    .sort();
}

/** Reads the PNG width and height from its IHDR chunk. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Whether the bytes start with the PNG signature. */
export function isPng(bytes: Uint8Array): boolean {
  return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

/** Whether the bytes start with the JPEG SOI marker. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Reads the layers of a PDF and whether each is shown when the file opens.
 *
 * @param bytes - PDF file.
 * @param intent - Visibility on screen or in print.
 * @returns Visibility by layer name.
 */
export async function layerStates(
  bytes: Uint8Array,
  intent: "display" | "print" = "display",
): Promise<Record<string, boolean>> {
  const { doc, close } = await openPdf(bytes);
  try {
    const config = await doc.getOptionalContentConfig({ intent });
    const states: Record<string, boolean> = {};
    for (const [, group] of config) states[group.name as string] = group.visible as boolean;
    return states;
  } finally {
    await close();
  }
}
