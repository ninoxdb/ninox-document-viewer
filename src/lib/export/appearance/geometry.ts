import type { PdfRect, Point } from "../../model/types";

/**
 * Bounding rectangle of points, grown by a margin.
 *
 * @param points - Points; must not be empty.
 * @param margin - Distance added on every side.
 * @returns The rectangle.
 */
export function boundsOf(points: readonly Point[], margin: number): PdfRect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return [
    Math.min(...xs) - margin,
    Math.min(...ys) - margin,
    Math.max(...xs) + margin,
    Math.max(...ys) + margin,
  ];
}

/**
 * Smallest rectangle containing both rectangles.
 *
 * @param a - First rectangle.
 * @param b - Second rectangle.
 * @returns The union.
 */
export function unionRect(a: PdfRect, b: PdfRect): PdfRect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/**
 * Normalizes a rectangle so `x1 <= x2` and `y1 <= y2`.
 *
 * @param rect - Any rectangle.
 * @returns The normalized rectangle.
 */
export function normalizeRect(rect: readonly number[]): PdfRect {
  return [
    Math.min(rect[0], rect[2]),
    Math.min(rect[1], rect[3]),
    Math.max(rect[0], rect[2]),
    Math.max(rect[1], rect[3]),
  ];
}

/**
 * Shrinks a rectangle on every side, never below zero size.
 *
 * @param rect - Rectangle.
 * @param inset - Distance removed from each side.
 * @returns The inset rectangle.
 */
export function insetRect(rect: PdfRect, inset: number): PdfRect {
  const dx = Math.min(inset, (rect[2] - rect[0]) / 2);
  const dy = Math.min(inset, (rect[3] - rect[1]) / 2);
  return [rect[0] + dx, rect[1] + dy, rect[2] - dx, rect[3] - dy];
}

/**
 * Splits a flat quad point list into quadrilaterals.
 *
 * @param quadPoints - 8 numbers per quad in Acrobat order: top-left, top-right, bottom-left,
 *   bottom-right. A trailing incomplete group is ignored.
 * @returns Quads as named corners.
 */
export function quadsOf(
  quadPoints: readonly number[],
): { tl: Point; tr: Point; bl: Point; br: Point }[] {
  const quads = [];
  for (let i = 0; i + 8 <= quadPoints.length; i += 8) {
    const q = quadPoints.slice(i, i + 8);
    quads.push({
      tl: { x: q[0], y: q[1] },
      tr: { x: q[2], y: q[3] },
      bl: { x: q[4], y: q[5] },
      br: { x: q[6], y: q[7] },
    });
  }
  return quads;
}

/**
 * Point at a fraction along the segment from `a` to `b`.
 *
 * @param a - Start.
 * @param b - End.
 * @param t - Fraction; 0 is `a`, 1 is `b`.
 * @returns The interpolated point.
 */
export function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * Distance between two points.
 *
 * @param a - First point.
 * @param b - Second point.
 * @returns Euclidean distance.
 */
export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
