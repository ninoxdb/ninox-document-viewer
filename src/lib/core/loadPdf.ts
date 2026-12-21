import { AnnotationType, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createId } from "../model/id";
import type { InsertedContent } from "../model/mutations";
import type {
  Annotation,
  FieldValue,
  FormWidget,
  PageRef,
  Rotation,
  SourceFile,
} from "../model/types";
import {
  importPageAnnotations,
  readAnnotationExtras,
  type PdfAnnotationExtras,
} from "../pdf/importAnnotations";
import { createDisplayPdf } from "../pdf/stripAnnotations";
import type { CoreWarning } from "./errors";

/** Opens and closes pdf.js documents; the browser and Node.js set pdf.js up differently. */
export interface PdfOpener {
  /**
   * @throws {PdfPasswordError} When a password is needed or wrong.
   */
  open(bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy>;
  close(doc: PDFDocumentProxy): Promise<void>;
}

/** A file attached to a page through a FileAttachment annotation. */
export interface PageFile {
  pageIndex: number;
  name: string;
  description: string;
  bytes: Uint8Array;
}

/** A PDF read into model content, as the viewer and the core open it. */
export interface LoadedPdf {
  source: SourceFile;
  /** pdf.js document to render and read text from; without the imported annotations. */
  display: PDFDocumentProxy;
  content: InsertedContent;
  /** Files attached to pages through FileAttachment annotations. */
  pageFiles: PageFile[];
  /** Model ids of imported annotations with foreign detail (D-5). */
  foreignIds: string[];
  /** Recoverable problems: the file opened, with less detail. */
  warnings: CoreWarning[];
}

/** Options for {@link loadPdf}. */
export interface LoadPdfOptions {
  password?: string;
  /** Annotation and field ids already used in the document the PDF goes into. */
  existingIds?: ReadonlySet<string>;
  /** Called after each batch of pages of a large file. */
  onProgress?(done: number, total: number): void;
}

/** The page annotations the PDF importer left to pdf.js, as kept on the source (NinoxDocumentViewerMergeXfdf MX6). */
function skippedAnnotations(
  extras: ReadonlyMap<string, PdfAnnotationExtras> | undefined,
  importedIds: readonly string[],
): Pick<SourceFile, "skippedNames" | "unnamedSkipped"> {
  const imported = new Set(importedIds);
  const skipped = [...(extras ?? [])].filter(
    ([key, entry]) => !imported.has(key) && entry.subtype !== "Widget",
  );
  return {
    skippedNames: skipped.flatMap(([, entry]) => (entry.name ? [entry.name] : [])),
    unnamedSkipped: skipped.some(
      ([, entry]) => !entry.name && entry.subtype !== "Popup" && entry.subtype !== "Link",
    ),
  };
}

/**
 * Reads a PDF into model content: pages, annotations, form fields and values, files attached to
 * pages, and the source record the export needs. The viewer and the headless core both open PDFs
 * with this function.
 *
 * @param file - File bytes and name.
 * @param opener - pdf.js setup of the environment.
 * @param options - Password, ids already taken and progress.
 * @returns The loaded PDF; `display` stays open until the caller closes it with `opener.close`.
 * @throws {PdfPasswordError} When a password is needed or wrong.
 */
export async function loadPdf(
  file: { bytes: Uint8Array; name: string },
  opener: PdfOpener,
  options: LoadPdfOptions = {},
): Promise<LoadedPdf> {
  const { password, existingIds = new Set<string>(), onProgress } = options;
  const warnings: CoreWarning[] = [];
  const doc = await opener.open(file.bytes, password);
  const key = createId();
  let extras: Awaited<ReturnType<typeof readAnnotationExtras>> | undefined;
  try {
    extras = await readAnnotationExtras(file.bytes, password);
  } catch (error) {
    // pdf.js can open some damaged files pdf-lib can't; we only lose /NM, /Subj, /IC then.
    warnings.push({
      code: "ANNOTATION_DETAILS",
      message: "reading annotation details failed",
      cause: error,
    });
  }
  const pages: PageRef[] = [];
  const annotations: Annotation[] = [];
  const fields: FormWidget[] = [];
  const formValues: Record<string, FieldValue> = {};
  const importedIds: string[] = [];
  const unnamedIds: string[] = [];
  const pageFiles: PageFile[] = [];
  const readPage = async (i: number) => {
    const page = await doc.getPage(i);
    const [x1, y1, x2, y2] = page.view;
    const ref: PageRef = {
      id: createId(),
      source: { kind: "pdf", sourceKey: key, index: i - 1 },
      width: x2 - x1,
      height: y2 - y1,
      originX: x1,
      originY: y1,
      baseRotation: (((page.rotate % 360) + 360) % 360) as Rotation,
      rotation: 0,
    };
    const items = await page.getAnnotations({ intent: "display" });
    const files = (
      items as Array<{
        annotationType: number;
        file?: { filename: string; content: Uint8Array; description?: string };
      }>
    )
      .filter((a) => a.annotationType === AnnotationType.FILEATTACHMENT && a.file)
      .map((a) => ({
        pageIndex: i - 1,
        name: a.file!.filename,
        description: a.file!.description ?? "",
        bytes: a.file!.content,
      }));
    return {
      ref,
      files,
      imported: importPageAnnotations(items as unknown[], ref.id, ref, extras),
    };
  };
  // The worker answers requests concurrently; batches keep large files fast without flooding it.
  const BATCH = 16;
  for (let start = 1; start <= doc.numPages; start += BATCH) {
    const end = Math.min(doc.numPages, start + BATCH - 1);
    const batch = await Promise.all(
      Array.from({ length: end - start + 1 }, (_, k) => readPage(start + k)),
    );
    for (const { ref, imported, files } of batch) {
      pages.push(ref);
      pageFiles.push(...files);
      annotations.push(...imported.annotations);
      fields.push(...imported.widgets);
      Object.assign(formValues, imported.formValues);
      importedIds.push(...imported.importedIds);
      unnamedIds.push(...imported.unnamedIds);
    }
    if (doc.numPages > BATCH) onProgress?.(end, doc.numPages);
  }
  // Ids must be unique across pages and documents; /NM values are not always.
  const taken = new Set(existingIds);
  for (let i = 0; i < annotations.length; i++) {
    if (taken.has(annotations[i].id)) {
      annotations[i] = { ...annotations[i], id: createId() };
      // A fresh id is as unrecognisable as a missing /NM for an .xfdf copy (NinoxDocumentViewerMergeXfdf gate).
      unnamedIds.push(annotations[i].id);
    }
    taken.add(annotations[i].id);
  }
  for (let i = 0; i < fields.length; i++) {
    if (taken.has(fields[i].id)) fields[i] = { ...fields[i], id: createId() };
    taken.add(fields[i].id);
  }
  // Read before `doc` may be closed below; the display copy has pdf-lib's producer.
  const info = (await doc.getMetadata().catch(() => null))?.info as
    { Producer?: unknown } | undefined;
  // pdf.js reports permissions only for encrypted files, also those with an owner password only (D-3);
  // pdf-lib's flag covers a failing pdf.js call.
  const permissions = await doc.getPermissions().catch(() => null);
  const encrypted = password !== undefined || !!extras?.encrypted || permissions !== null;
  let display = doc;
  if (importedIds.length > 0 || password !== undefined) {
    try {
      const bytes = await createDisplayPdf(file.bytes, password, importedIds);
      display = await opener.open(bytes);
      void opener.close(doc);
    } catch (error) {
      // The file still opens; pdf.js then also draws the imported annotations.
      warnings.push({
        code: "DISPLAY_COPY",
        message: "creating the display copy failed",
        cause: error,
      });
    }
  }
  const source: SourceFile = {
    key,
    kind: "pdf",
    name: file.name,
    mimeType: "application/pdf",
    bytes: file.bytes,
    password,
    importedIds,
    producer: typeof info?.Producer === "string" ? info.Producer : undefined,
    stableIds: extras !== undefined,
    ...skippedAnnotations(extras, importedIds),
    unnamedIds,
    encrypted,
    permissions: permissions ? [...permissions] : null,
    ...(extras?.burned.size ? { burned: extras.burned } : {}),
    openedFormValues: { ...formValues },
    openedFields: [...fields],
  };
  const foreignIds = annotations
    .filter((a) => a.sourceId !== undefined && extras?.get(a.sourceId)?.foreign)
    .map((a) => a.id);
  return {
    source,
    display,
    content: { pages, annotations, fields, formValues },
    pageFiles,
    foreignIds,
    warnings,
  };
}
