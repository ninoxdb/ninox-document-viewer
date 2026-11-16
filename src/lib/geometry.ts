import type { PageRef, PdfRect, Point, Rotation } from "./model/types";

/** A rectangle in screen space (CSS pixels, y down) relative to the page's top-left corner. */
export interface ViewRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Total clockwise rotation a page is displayed with.
 *
 * @param page - The page.
 * @returns The sum of the source rotation and the user rotation, normalized to 0..270.
 */
export function totalRotation(page: Pick<PageRef, "baseRotation" | "rotation">): Rotation {
  return ((((page.baseRotation + page.rotation) % 360) + 360) % 360) as Rotation;
}

/**
 * Size of a page on screen.
 *
 * @param page - The page.
 * @param scale - Zoom factor, 1 = 100 % = 1 CSS pixel per PDF unit.
 * @returns Width and height in CSS pixels after rotation.
 */
export function viewSize(
  page: Pick<PageRef, "width" | "height" | "baseRotation" | "rotation">,
  scale: number,
): { width: number; height: number } {
  const quarter = totalRotation(page) % 180 !== 0;
  return {
    width: (quarter ? page.height : page.width) * scale,
    height: (quarter ? page.width : page.height) * scale,
  };
}

type PageGeometry = Pick<
  PageRef,
  "width" | "height" | "baseRotation" | "rotation" | "originX" | "originY"
>;

/**
 * Converts a point from PDF user space to screen space.
 *
 * @param page - The page the point lies on.
 * @param scale - Zoom factor.
 * @param point - Point in PDF user space.
 * @returns Point in CSS pixels relative to the top-left corner of the displayed page.
 */
export function pdfToView(page: PageGeometry, scale: number, point: Point): Point {
  // Unrotated top-down coordinates first, then rotate the page box clockwise.
  const x = point.x - (page.originX ?? 0);
  const y = page.height - (point.y - (page.originY ?? 0));
  const { width: w, height: h } = page;
  switch (totalRotation(page)) {
    case 90:
      return { x: (h - y) * scale, y: x * scale };
    case 180:
      return { x: (w - x) * scale, y: (h - y) * scale };
    case 270:
      return { x: y * scale, y: (w - x) * scale };
    default:
      return { x: x * scale, y: y * scale };
  }
}

/**
 * Converts a point from screen space to PDF user space. Inverse of {@link pdfToView}.
 *
 * @param page - The page the point lies on.
 * @param scale - Zoom factor.
 * @param point - Point in CSS pixels relative to the displayed page's top-left corner.
 * @returns Point in PDF user space.
 */
export function viewToPdf(page: PageGeometry, scale: number, point: Point): Point {
  const vx = point.x / scale;
  const vy = point.y / scale;
  const { width: w, height: h } = page;
  let x: number;
  let y: number;
  switch (totalRotation(page)) {
    case 90:
      x = vy;
      y = h - vx;
      break;
    case 180:
      x = w - vx;
      y = h - vy;
      break;
    case 270:
      x = w - vy;
      y = vx;
      break;
    default:
      x = vx;
      y = vy;
  }
  return { x: x + (page.originX ?? 0), y: h - y + (page.originY ?? 0) };
}

/**
 * Converts a PDF rectangle to a screen rectangle.
 *
 * @param page - The page the rectangle lies on.
 * @param scale - Zoom factor.
 * @param rect - Rectangle in PDF user space.
 * @returns The axis-aligned screen rectangle covering it.
 */
export function pdfRectToView(page: PageGeometry, scale: number, rect: PdfRect): ViewRect {
  const a = pdfToView(page, scale, { x: rect[0], y: rect[1] });
  const b = pdfToView(page, scale, { x: rect[2], y: rect[3] });
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/**
 * Builds a normalized rectangle from two corner points.
 *
 * @param a - First corner.
 * @param b - Opposite corner.
 * @returns Rectangle with `x1 <= x2` and `y1 <= y2`.
 */
export function rectFromPoints(a: Point, b: Point): PdfRect {
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
}

/**
 * Bounding box of a set of points, grown by a margin on every side.
 *
 * @param points - Points to enclose; must not be empty.
 * @param margin - Extra space, e.g. half the stroke width.
 * @returns The bounding rectangle.
 * @throws {RangeError} When `points` is empty.
 */
export function boundsOf(points: readonly Point[], margin = 0): PdfRect {
  if (points.length === 0) throw new RangeError("boundsOf needs at least one point");
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const p of points) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  return [x1 - margin, y1 - margin, x2 + margin, y2 + margin];
}

/**
 * Converts a flat quad point list (TL, TR, BL, BR per quad) to its bounding box.
 *
 * @param quadPoints - 8 numbers per quadrilateral.
 * @returns The bounding rectangle.
 */
export function quadPointsBounds(quadPoints: readonly number[]): PdfRect {
  const points: Point[] = [];
  for (let i = 0; i + 1 < quadPoints.length; i += 2) {
    points.push({ x: quadPoints[i], y: quadPoints[i + 1] });
  }
  return boundsOf(points);
}

/**
 * Tests whether a point lies inside a rectangle.
 *
 * @param rect - The rectangle.
 * @param point - The point.
 * @param tolerance - Extra margin around the rectangle.
 * @returns True when inside or on the edge.
 */
export function rectContains(rect: PdfRect, point: Point, tolerance = 0): boolean {
  return (
    point.x >= rect[0] - tolerance &&
    point.x <= rect[2] + tolerance &&
    point.y >= rect[1] - tolerance &&
    point.y <= rect[3] + tolerance
  );
}

/**
 * Tests whether two rectangles overlap.
 *
 * @param a - First rectangle.
 * @param b - Second rectangle.
 * @returns True when they share at least one point.
 */
export function rectsIntersect(a: PdfRect, b: PdfRect): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/**
 * Shortest distance from a point to a line segment.
 *
 * @param p - The point.
 * @param a - Segment start.
 * @param b - Segment end.
 * @returns The Euclidean distance.
 */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Shortest distance from a point to a polyline.
 *
 * @param p - The point.
 * @param points - Polyline vertices; a single vertex is treated as a dot.
 * @returns The distance, or `Infinity` for an empty polyline.
 */
export function distanceToPolyline(p: Point, points: readonly Point[]): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return Math.hypot(p.x - points[0].x, p.y - points[0].y);
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    best = Math.min(best, distanceToSegment(p, points[i - 1], points[i]));
  }
  return best;
}

/**
 * Maps a point from one rectangle to another, preserving its relative position.
 *
 * @param point - Point inside `from`.
 * @param from - Source rectangle.
 * @param to - Target rectangle.
 * @returns The mapped point.
 */
export function mapPoint(point: Point, from: PdfRect, to: PdfRect): Point {
  const fw = from[2] - from[0] || 1;
  const fh = from[3] - from[1] || 1;
  return {
    x: to[0] + ((point.x - from[0]) / fw) * (to[2] - to[0]),
    y: to[1] + ((point.y - from[1]) / fh) * (to[3] - to[1]),
  };
}

/**
 * Clamps a value into a range.
 *
 * @param value - Input value.
 * @param min - Lower bound.
 * @param max - Upper bound.
 * @returns `value` limited to `[min, max]`.
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts a point inside the unrotated page box (CSS pixels, y down, origin
 * top-left of the unrotated page) to PDF user space. Layers that rotate with the
 * page via CSS use this space.
 *
 * @param page - The page.
 * @param scale - Zoom factor.
 * @param point - Point in unrotated page pixels.
 * @returns Point in PDF user space.
 */
export function pageSpaceToPdf(
  page: Pick<PageRef, "height" | "originX" | "originY">,
  scale: number,
  point: Point,
): Point {
  return {
    x: point.x / scale + (page.originX ?? 0),
    y: page.height - point.y / scale + (page.originY ?? 0),
  };
}

/**
 * Converts a PDF rectangle to the unrotated page box (CSS pixels, y down).
 *
 * @param page - The page.
 * @param scale - Zoom factor.
 * @param rect - Rectangle in PDF user space.
 * @returns Position and size in unrotated page pixels.
 */
export function pdfRectToPageSpace(
  page: Pick<PageRef, "height" | "originX" | "originY">,
  scale: number,
  rect: PdfRect,
): ViewRect {
  const ox = page.originX ?? 0;
  const oy = page.originY ?? 0;
  return {
    left: (rect[0] - ox) * scale,
    top: (page.height - (rect[3] - oy)) * scale,
    width: (rect[2] - rect[0]) * scale,
    height: (rect[3] - rect[1]) * scale,
  };
}
