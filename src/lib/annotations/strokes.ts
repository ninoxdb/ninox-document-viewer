import type { Point } from "../model/types";

/**
 * Normalizes drawn strokes to the unit square of their bounding box (y down),
 * the format of ink stamp appearances.
 *
 * @param strokes - Strokes in canvas pixels; at least one point in total.
 * @param padding - Space added around the strokes, in the same unit.
 * @returns Normalized strokes and the width/height ratio of the padded box.
 */
export function normalizeStrokes(
  strokes: Point[][],
  padding: number,
): { strokes: Point[][]; aspectRatio: number } {
  const points = strokes.flat();
  const minX = Math.min(...points.map((p) => p.x)) - padding;
  const minY = Math.min(...points.map((p) => p.y)) - padding;
  const w = Math.max(1, Math.max(...points.map((p) => p.x)) + padding - minX);
  const h = Math.max(1, Math.max(...points.map((p) => p.y)) + padding - minY);
  return {
    strokes: strokes.map((s) => s.map((p) => ({ x: (p.x - minX) / w, y: (p.y - minY) / h }))),
    aspectRatio: w / h,
  };
}
