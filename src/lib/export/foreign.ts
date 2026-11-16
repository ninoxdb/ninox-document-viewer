import { PDFArray, PDFName, PDFNumber, type PDFPage, type PDFRef } from "@cantoo/pdf-lib";
import { destinationSlot, resolveDestination } from "./destinations";
import { annotsOf, asArray, asDict, refsOf, removeRef } from "./pdfObjects";
import type { LoadedSource } from "./sources";

/**
 * Prepares a secondary source so its pages can be copied without dragging in other pages.
 *
 * pdf-lib's object copier follows every reference. Annotation `/P` entries, link destinations
 * and article beads point at pages, so copying one page would silently copy its neighbours as
 * orphan objects. `/P` is dropped (it is rewritten for every output page later) and page
 * references in link destinations become page indices, which {@link relinkCopiedPage} maps to
 * output pages after copying.
 *
 * @param source - Secondary source; its document is modified in place.
 */
export function prepareForeignSource(source: LoadedSource): void {
  const { doc } = source;
  const { context } = doc;
  const pages = doc.getPages();
  const indexByRef = new Map<PDFRef, number>(pages.map((page, i) => [page.ref, i]));
  for (const page of pages) {
    page.node.delete(PDFName.of("B"));
    for (const ref of refsOf(asArray(context, page.node.get(PDFName.of("Annots"))))) {
      const annot = asDict(context, ref);
      if (!annot) continue;
      annot.delete(PDFName.of("P"));
      const slot = destinationSlot(context, annot);
      if (!slot) continue;
      const explicit = resolveDestination(doc, slot.holder.get(PDFName.of(slot.key)));
      const target = explicit?.get(0);
      const index = target ? indexByRef.get(target as PDFRef) : undefined;
      if (explicit && index !== undefined) {
        const numeric = explicit.clone();
        numeric.set(0, PDFNumber.of(index));
        slot.holder.set(PDFName.of(slot.key), numeric);
      } else {
        // Named destinations of another file cannot be resolved once copied.
        slot.holder.delete(PDFName.of(slot.key));
      }
    }
  }
}

/**
 * Points the links of a copied page back at real pages.
 *
 * @param page - Page copied from a source prepared by {@link prepareForeignSource}.
 * @param resolvePage - Maps a source page index to its output page, if that page is exported.
 */
export function relinkCopiedPage(
  page: PDFPage,
  resolvePage: (sourceIndex: number) => PDFRef | undefined,
): void {
  const { context } = page.doc;
  const annots = annotsOf(context, page.node);
  for (const ref of refsOf(annots)) {
    const annot = asDict(context, ref);
    const slot = annot && destinationSlot(context, annot);
    const dest = slot && slot.holder.lookup(PDFName.of(slot.key));
    const index = dest instanceof PDFArray ? dest.get(0) : undefined;
    if (!(index instanceof PDFNumber)) continue;
    const target = resolvePage(index.asNumber());
    if (target) {
      (dest as PDFArray).set(0, target);
    } else {
      removeRef(annots, ref);
    }
  }
}
