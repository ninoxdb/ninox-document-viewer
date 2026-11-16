import { createId } from "../model/id";
import type { Annotation, PageRef } from "../model/types";
import { outerRect, translateAnnotation } from "./ops";

/**
 * Annotations last copied in this browser tab (AP1.6). Module state, so it outlives a viewer that
 * is closed and opened again and is shared with every viewer of the tab; a reload clears it.
 */
let copied: readonly Annotation[] = [];

/** Offset of a paste onto the page the annotations came from, in PDF units (right and down). */
const PASTE_OFFSET = 10;

/**
 * Replaces the clipboard.
 *
 * @param annotations - Annotations to copy; the caller leaves out what must not be copied.
 */
export function copyAnnotations(annotations: readonly Annotation[]): void {
  copied = [...annotations];
}

/** Shift that keeps `[from, to]` inside `[min, max]`, preferring the low edge. */
function inside(from: number, to: number, min: number, max: number): number {
  if (from < min) return min - from;
  return to > max ? Math.max(max - to, min - from) : 0;
}

/**
 * Copies of the clipboard for a page: at the same positions, shifted on the page they came from,
 * clamped to the page, with new ids and the current author and time. Replies, review status, lock,
 * the import-only `sourceId`, `pdfExtras` and `flatten`, and a signature's `signingLine` are not copied.
 *
 * @param page - Target page.
 * @param who - Author name, optional host user id and the creation time.
 * @returns The new annotations; empty when nothing was copied.
 */
export function pasteAnnotations(
  page: PageRef,
  who: { author: string; authorId?: string; now: string },
): Annotation[] {
  const ox = page.originX ?? 0;
  const oy = page.originY ?? 0;
  return copied.map((a) => {
    const shift = a.pageId === page.id ? PASTE_OFFSET : 0;
    const moved = translateAnnotation(a, shift, -shift);
    const [x1, y1, x2, y2] = outerRect(moved);
    const placed: Annotation = {
      ...translateAnnotation(
        moved,
        inside(x1, x2, ox, ox + page.width),
        inside(y1, y2, oy, oy + page.height),
      ),
      id: createId(),
      pageId: page.id,
      author: who.author,
      createdAt: who.now,
      modifiedAt: who.now,
      status: "none",
      replies: [],
      locked: false,
    };
    delete placed.authorId;
    delete placed.sourceId;
    delete placed.pdfExtras;
    delete placed.flatten;
    // A signing line belongs to the signing act, not to a copy (sign-record SL5).
    if (placed.type === "stamp") delete placed.signingLine;
    return who.authorId ? { ...placed, authorId: who.authorId } : placed;
  });
}
