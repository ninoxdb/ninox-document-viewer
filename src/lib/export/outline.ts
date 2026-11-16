import {
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  type PDFContext,
  type PDFDocument,
} from "@cantoo/pdf-lib";
import type { UserBookmark } from "../model/types";
import type { OutputPage } from "./assemble";
import { destinationPage, destinationSlot } from "./destinations";
import { annotsOf, asDict, nameOf, numberOf, refsOf, removeRef } from "./pdfObjects";

const MAX_ITEMS = 100_000;

/**
 * Removes outline items and links that point at pages missing from the output.
 *
 * An outline item with children keeps its place (the children may still be valid) and only
 * loses its destination. Counts are recomputed afterwards.
 *
 * @param doc - Output document.
 * @param outputPages - Output pages.
 */
export function pruneDestinations(doc: PDFDocument, outputPages: readonly OutputPage[]): void {
  const present = new Set(outputPages.map((p) => p.page.ref));
  const isGone = (dict: PDFDict) => {
    const slot = destinationSlot(doc.context, dict);
    const page = slot && destinationPage(doc, slot.holder.get(PDFName.of(slot.key)));
    return page !== undefined && !present.has(page);
  };

  for (const { page } of outputPages) {
    const annots = annotsOf(doc.context, page.node);
    for (const ref of refsOf(annots)) {
      const annot = asDict(doc.context, ref);
      if (annot && nameOf(doc.context, annot, "Subtype") === "Link" && isGone(annot)) {
        removeRef(annots, ref);
      }
    }
  }

  const outlines = asDict(doc.context, doc.catalog.get(PDFName.of("Outlines")));
  if (!outlines) return;
  pruneChildren(doc.context, outlines, isGone, { visited: 0 });
  updateCounts(doc.context, outlines, true, { visited: 0 });
}

function pruneChildren(
  context: PDFContext,
  parent: PDFDict,
  isGone: (item: PDFDict) => boolean,
  guard: { visited: number },
): void {
  let ref = parent.get(PDFName.of("First"));
  while (ref instanceof PDFRef && guard.visited++ < MAX_ITEMS) {
    const item = asDict(context, ref) as PDFDict;
    const next = item.get(PDFName.of("Next"));
    pruneChildren(context, item, isGone, guard);
    if (isGone(item)) {
      if (item.has(PDFName.of("First"))) {
        item.delete(PDFName.of("Dest"));
        item.delete(PDFName.of("A"));
      } else {
        unlink(context, parent, item);
      }
    }
    ref = next;
  }
}

function unlink(context: PDFContext, parent: PDFDict, item: PDFDict): void {
  const prev = item.get(PDFName.of("Prev"));
  const next = item.get(PDFName.of("Next"));
  const prevDict = asDict(context, prev);
  const nextDict = asDict(context, next);
  if (prevDict) {
    if (next) prevDict.set(PDFName.of("Next"), next);
    else prevDict.delete(PDFName.of("Next"));
  } else if (next) {
    parent.set(PDFName.of("First"), next);
  } else {
    parent.delete(PDFName.of("First"));
  }
  if (nextDict) {
    if (prev) nextDict.set(PDFName.of("Prev"), prev);
    else nextDict.delete(PDFName.of("Prev"));
  } else if (prev) {
    parent.set(PDFName.of("Last"), prev);
  } else {
    parent.delete(PDFName.of("Last"));
  }
}

/**
 * Recomputes `/Count` per ISO 32000-1 12.3.3: open items count their visible descendants,
 * closed items store the negative number of descendants that would show when opened.
 *
 * @returns The number of items visible below `node` if it is open.
 */
function updateCounts(
  context: PDFContext,
  node: PDFDict,
  isRoot: boolean,
  guard: { visited: number },
): number {
  let visible = 0;
  let ref = node.get(PDFName.of("First"));
  while (ref instanceof PDFRef && guard.visited++ < MAX_ITEMS) {
    const item = asDict(context, ref) as PDFDict;
    const wasOpen = (numberOf(context, item, "Count") ?? 0) > 0;
    const below = updateCounts(context, item, false, guard);
    visible += 1 + (wasOpen ? below : 0);
    ref = item.get(PDFName.of("Next"));
  }
  if (isRoot) {
    node.set(PDFName.of("Count"), PDFNumber.of(visible));
  } else if (visible === 0) {
    node.delete(PDFName.of("Count"));
  } else {
    const open = (numberOf(context, node, "Count") ?? 0) > 0;
    node.set(PDFName.of("Count"), PDFNumber.of(open ? visible : -visible));
  }
  return visible;
}

/**
 * Appends the user's bookmarks as top-level outline items, after any existing outline.
 *
 * @param doc - Output document.
 * @param bookmarks - User bookmarks in model order.
 * @param pageById - Output page per model page id; bookmarks of unexported pages are skipped.
 */
export function addBookmarks(
  doc: PDFDocument,
  bookmarks: readonly UserBookmark[],
  pageById: ReadonlyMap<string, OutputPage>,
): void {
  const targets = bookmarks.filter((b) => pageById.has(b.pageId));
  if (targets.length === 0) return;
  const { context } = doc;
  const outlines =
    asDict(context, doc.catalog.get(PDFName.of("Outlines"))) ?? context.obj({ Type: "Outlines" });
  let outlinesRef = doc.catalog.get(PDFName.of("Outlines"));
  if (!(outlinesRef instanceof PDFRef)) {
    // Items need an indirect parent reference.
    outlinesRef = context.register(outlines);
    doc.catalog.set(PDFName.of("Outlines"), outlinesRef);
  }
  let last = outlines.get(PDFName.of("Last"));

  for (const bookmark of targets) {
    const page = (pageById.get(bookmark.pageId) as OutputPage).page;
    const item = context.obj({
      Parent: outlinesRef,
      Dest: [page.ref, PDFName.of("Fit")],
    });
    item.set(PDFName.of("Title"), PDFHexString.fromText(bookmark.title));
    const ref = context.register(item);
    const lastItem = asDict(context, last);
    if (lastItem && last instanceof PDFRef) {
      lastItem.set(PDFName.of("Next"), ref);
      item.set(PDFName.of("Prev"), last);
    } else {
      outlines.set(PDFName.of("First"), ref);
    }
    outlines.set(PDFName.of("Last"), ref);
    last = ref;
  }
  updateCounts(context, outlines, true, { visited: 0 });
}
