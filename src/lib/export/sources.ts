import { PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { DocumentModel, SourceFile, SourceRegistry } from "../model/types";
import { parsePdfjsId } from "./pdfObjects";
import { ExportError, type WarningSink } from "./types";

/** A PDF source opened for export. */
export interface LoadedSource {
  key: string;
  file: SourceFile;
  doc: PDFDocument;
  /** The output is built inside this document. */
  isPrimary: boolean;
  /** References from `file.importedIds` that could be parsed. */
  importedRefs: Set<PDFRef>;
}

/**
 * Finds the key of the primary source: the source of the first PDF page in model order.
 *
 * @param model - Document model.
 * @returns The source key, or `undefined` when the model has no PDF pages.
 */
export function primarySourceKey(model: DocumentModel): string | undefined {
  for (const page of model.pages) {
    if (page.source.kind === "pdf") return page.source.sourceKey;
  }
  return undefined;
}

/**
 * Returns a source from the registry.
 *
 * @param sources - Source registry.
 * @param key - Source key.
 * @returns The source file.
 * @throws {ExportError} `SOURCE_MISSING` when the key is unknown.
 */
export function requireSource(sources: SourceRegistry, key: string): SourceFile {
  const file = sources.get(key);
  if (!file) throw new ExportError("SOURCE_MISSING", `Source "${key}" is not in the registry.`);
  return file;
}

/**
 * Opens every PDF source the export needs: the primary source and the sources of selected pages.
 *
 * @param model - Document model.
 * @param sources - Source registry.
 * @param pageIndices - Selected model page indices.
 * @param warn - Receives a warning for imported ids that are not object references.
 * @returns Loaded sources by key.
 * @throws {ExportError} `SOURCE_MISSING`, `SOURCE_PASSWORD` or `SOURCE_INVALID`.
 */
export async function loadPdfSources(
  model: DocumentModel,
  sources: SourceRegistry,
  pageIndices: readonly number[],
  warn: WarningSink,
): Promise<Map<string, LoadedSource>> {
  const primaryKey = primarySourceKey(model);
  const keys = new Set<string>(primaryKey === undefined ? [] : [primaryKey]);
  for (const index of pageIndices) {
    const source = model.pages[index].source;
    if (source.kind === "pdf") keys.add(source.sourceKey);
  }

  const loaded = new Map<string, LoadedSource>();
  for (const key of keys) {
    const file = requireSource(sources, key);
    loaded.set(key, {
      key,
      file,
      doc: await openPdf(file),
      isPrimary: key === primaryKey,
      importedRefs: parseImportedIds(file, warn),
    });
  }
  return loaded;
}

async function openPdf(file: SourceFile): Promise<PDFDocument> {
  try {
    // An empty password opens files that are encrypted only to restrict permissions; the
    // password is ignored for unencrypted files.
    return await PDFDocument.load(file.bytes, {
      password: file.password ?? "",
      updateMetadata: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/password/i.test(message)) {
      throw new ExportError("SOURCE_PASSWORD", `Wrong or missing password for "${file.name}".`);
    }
    throw new ExportError("SOURCE_INVALID", `"${file.name}" could not be read: ${message}`);
  }
}

function parseImportedIds(file: SourceFile, warn: WarningSink): Set<PDFRef> {
  const refs = new Set<PDFRef>();
  for (const id of file.importedIds) {
    const ref = parsePdfjsId(id);
    if (ref) {
      refs.add(ref);
    } else {
      warn({
        code: "IMPORTED_ID_UNKNOWN",
        message: `Imported id "${id}" of "${file.name}" is not an object reference; the original stays in the file.`,
      });
    }
  }
  return refs;
}
