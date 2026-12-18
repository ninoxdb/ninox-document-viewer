import { createId } from "./id";
import type { PageRef } from "./types";

/** A4 portrait in PDF points: the size of a blank page in a document without pages. */
export const A4 = { width: 595.28, height: 841.89 } as const;

/**
 * An empty page as the viewer inserts it ("Insert blank page"): the size of the page before
 * `index` (the first page when inserting at the front), A4 portrait when there is none.
 *
 * @param pages - Pages of the document.
 * @param index - Where the page will be inserted.
 * @returns The page.
 */
export function blankPageAt(pages: readonly PageRef[], index: number): PageRef {
  const neighbour = pages[Math.max(0, Math.min(index - 1, pages.length - 1))];
  return {
    id: createId(),
    source: { kind: "blank" },
    width: neighbour?.width ?? A4.width,
    height: neighbour?.height ?? A4.height,
    baseRotation: 0,
    rotation: 0,
  };
}
