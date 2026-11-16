import type { PdfRect } from "./model/types";

/** Axis-aligned box in screen space. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Merges the many small client rectangles of a text selection into one box per
 * line, so a highlight becomes a few clean quads instead of one per glyph run.
 *
 * @param boxes - Client rectangles of the selection.
 * @param minSize - Boxes thinner than this are dropped (empty line-end rects).
 * @returns One box per visual line, top to bottom.
 */
export function mergeLineBoxes(boxes: readonly Box[], minSize = 1): Box[] {
  const lines: Box[] = [];
  const sorted = boxes
    .filter((b) => b.right - b.left >= minSize && b.bottom - b.top >= minSize)
    .sort((a, b) => a.top - b.top || a.left - b.left);
  for (const box of sorted) {
    const line = lines.find((l) => {
      const overlap = Math.min(l.bottom, box.bottom) - Math.max(l.top, box.top);
      const height = Math.min(l.bottom - l.top, box.bottom - box.top);
      const gap = Math.max(box.left - l.right, l.left - box.right);
      return overlap > height * 0.5 && gap < height * 2;
    });
    if (line) {
      line.left = Math.min(line.left, box.left);
      line.right = Math.max(line.right, box.right);
      line.top = Math.min(line.top, box.top);
      line.bottom = Math.max(line.bottom, box.bottom);
    } else {
      lines.push({ ...box });
    }
  }
  return lines;
}

/**
 * Converts PDF rectangles into a flat quad point list (TL, TR, BL, BR).
 *
 * @param rects - Normalized rectangles in PDF user space.
 * @returns 8 numbers per rectangle.
 */
export function rectsToQuadPoints(rects: readonly PdfRect[]): number[] {
  return rects.flatMap(([x1, y1, x2, y2]) => [x1, y2, x2, y2, x1, y1, x2, y1]);
}
