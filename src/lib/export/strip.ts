import { PDFName, PDFRef } from "@cantoo/pdf-lib";
import type { DocumentModel } from "../model/types";
import { asArray, asDict, nameOf, parsePdfjsId, refsOf, removeRef } from "./pdfObjects";
import type { LoadedSource } from "./sources";

/**
 * Source references of the annotations the user chose to flatten (D-6d), by source key. They are
 * kept by {@link stripImported} so their original appearance can be flattened.
 *
 * @param model - Document model.
 * @returns References by source key.
 */
export function flattenedRefs(model: DocumentModel): Map<string, Set<PDFRef>> {
  const refs = new Map<string, Set<PDFRef>>();
  for (const annotation of model.annotations) {
    const ref =
      annotation.flatten && annotation.sourceId ? parsePdfjsId(annotation.sourceId) : undefined;
    const page = model.pages.find((p) => p.id === annotation.pageId);
    if (!ref || page?.source.kind !== "pdf") continue;
    const set = refs.get(page.source.sourceKey) ?? new Set<PDFRef>();
    set.add(ref);
    refs.set(page.source.sourceKey, set);
  }
  return refs;
}

/**
 * Removes the annotations and widgets the model imported from a source's pages, because the
 * model writes its own version of them.
 *
 * Widgets the model still holds (`kept`) stay; they are moved and resized later. Popups of
 * removed annotations go with them. Fields of removed widgets are cleaned up by field pruning.
 *
 * @param source - Loaded source; its document is modified in place.
 * @param kept - Imported widget references the model still holds.
 */
export function stripImported(source: LoadedSource, kept: ReadonlySet<PDFRef>): void {
  if (source.importedRefs.size === 0) return;
  const { context } = source.doc;
  for (const page of source.doc.getPages()) {
    const annots = asArray(context, page.node.get(PDFName.of("Annots")));
    if (!annots) continue;
    const removed = new Set<PDFRef>();
    for (const ref of refsOf(annots)) {
      if (!source.importedRefs.has(ref) || kept.has(ref)) continue;
      removed.add(ref);
      const popup = asDict(context, ref)?.get(PDFName.of("Popup"));
      if (popup instanceof PDFRef) removed.add(popup);
    }
    for (const ref of refsOf(annots)) {
      const annot = asDict(context, ref);
      if (!annot || nameOf(context, annot, "Subtype") !== "Popup") continue;
      const parent = annot.get(PDFName.of("Parent"));
      if (parent instanceof PDFRef && removed.has(parent)) removed.add(ref);
    }
    for (const ref of removed) removeRef(annots, ref);
  }
}
