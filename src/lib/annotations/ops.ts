import {
  boundsOf,
  distanceToPolyline,
  mapPoint,
  quadPointsBounds,
  rectContains,
} from "../geometry";
import type { Annotation, Callout, FreeTextAnnotation, PdfRect, Point } from "../model/types";

const movePoint = (p: Point, dx: number, dy: number): Point => ({ x: p.x + dx, y: p.y + dy });

const moveRect = (r: PdfRect, dx: number, dy: number): PdfRect => [
  r[0] + dx,
  r[1] + dy,
  r[2] + dx,
  r[3] + dy,
];

/**
 * Moves an annotation and all of its geometry.
 *
 * @param annotation - Annotation to move.
 * @param dx - Horizontal offset in PDF units.
 * @param dy - Vertical offset in PDF units (positive is up).
 * @returns A moved copy.
 */
export function translateAnnotation<T extends Annotation>(
  annotation: T,
  dx: number,
  dy: number,
): T {
  const rect = moveRect(annotation.rect, dx, dy);
  const a: Annotation = annotation;
  switch (a.type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "squiggly":
      return {
        ...a,
        rect,
        quadPoints: a.quadPoints.map((v, i) => v + (i % 2 === 0 ? dx : dy)),
      } as T;
    case "ink":
      return { ...a, rect, strokes: a.strokes.map((s) => s.map((p) => movePoint(p, dx, dy))) } as T;
    case "line":
      return { ...a, rect, start: movePoint(a.start, dx, dy), end: movePoint(a.end, dx, dy) } as T;
    case "polygon":
    case "polyline":
      return { ...a, rect, vertices: a.vertices.map((p) => movePoint(p, dx, dy)) } as T;
    case "freetext": {
      const c = a.callout;
      if (!c) return { ...a, rect } as T;
      const knee = c.knee && movePoint(c.knee, dx, dy);
      const tip = movePoint(c.tip, dx, dy);
      const callout = { ...c, tip, ...(knee ? { knee } : {}), end: movePoint(c.end, dx, dy) };
      return { ...a, rect, callout } as T;
    }
    case "caret":
      return a.replaced
        ? ({
            ...a,
            rect,
            replaced: { quadPoints: a.replaced.quadPoints.map((v, i) => v + (i % 2 ? dy : dx)) },
          } as T)
        : ({ ...a, rect } as T);
    default:
      return { ...a, rect } as T;
  }
}

/** Room around a callout's leader line for its arrow head, in PDF units. */
const CALLOUT_MARGIN = 6;

/**
 * Outer rectangle of an annotation as PDF `/Rect` and XFDF `rect` store it: a callout's text box
 * grown by its `/RD`, otherwise `rect`.
 *
 * @param annotation - Any annotation.
 * @returns The outer rectangle.
 */
export function outerRect(annotation: Annotation): PdfRect {
  if (annotation.type !== "freetext" || !annotation.callout) return annotation.rect;
  const [l, t, r, b] = annotation.callout.rd;
  const [x1, y1, x2, y2] = annotation.rect;
  return [x1 - l, y1 - b, x2 + r, y2 + t];
}

/**
 * The points of a callout's leader line, from the tip to the box.
 *
 * @param callout - Callout geometry.
 * @returns Tip, knee (if any) and end.
 */
export function leaderPoints(callout: Callout): Point[] {
  return callout.knee ? [callout.tip, callout.knee, callout.end] : [callout.tip, callout.end];
}

/**
 * Recomputes a callout's `/RD` so its outer rectangle holds the box, the leader line and the arrow.
 *
 * @param annotation - A free text annotation; others are returned unchanged.
 * @returns The fitted copy.
 */
export function fitCallout<T extends Annotation>(annotation: T): T {
  const a: Annotation = annotation;
  if (a.type !== "freetext" || !a.callout) return annotation;
  const line = boundsOf(leaderPoints(a.callout), CALLOUT_MARGIN);
  const [x1, y1, x2, y2] = a.rect;
  const rd = [
    Math.max(0, x1 - line[0]),
    Math.max(0, line[3] - y2),
    Math.max(0, line[2] - x2),
    Math.max(0, y1 - line[1]),
  ];
  return { ...a, callout: { ...a.callout, rd } } as T;
}

/**
 * Moves a callout's text box with its knee; the tip stays where it points (AP2.3).
 *
 * @param annotation - Callout to move.
 * @param dx - Horizontal offset in PDF units.
 * @param dy - Vertical offset in PDF units.
 * @returns The moved callout.
 */
export function moveCalloutBox(
  annotation: FreeTextAnnotation,
  dx: number,
  dy: number,
): FreeTextAnnotation {
  const moved = translateAnnotation(annotation, dx, dy);
  return moved.callout && annotation.callout
    ? fitCallout({ ...moved, callout: { ...moved.callout, tip: annotation.callout.tip } })
    : moved;
}

/**
 * Resizes an annotation to a new bounding rectangle, scaling its geometry.
 *
 * @param annotation - Annotation to resize.
 * @param rect - New normalized bounding rectangle.
 * @returns A resized copy.
 */
export function resizeAnnotation<T extends Annotation>(annotation: T, rect: PdfRect): T {
  const from = annotation.rect;
  const map = (p: Point) => mapPoint(p, from, rect);
  const a: Annotation = annotation;
  switch (a.type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "squiggly": {
      const quadPoints: number[] = [];
      for (let i = 0; i + 1 < a.quadPoints.length; i += 2) {
        const p = map({ x: a.quadPoints[i], y: a.quadPoints[i + 1] });
        quadPoints.push(p.x, p.y);
      }
      return { ...a, rect, quadPoints } as T;
    }
    case "ink":
      return { ...a, rect, strokes: a.strokes.map((s) => s.map(map)) } as T;
    case "line":
      return { ...a, rect, start: map(a.start), end: map(a.end) } as T;
    case "polygon":
    case "polyline":
      return { ...a, rect, vertices: a.vertices.map(map) } as T;
    case "freetext":
      // The box is resized; the tip and knee stay, the line end follows the box edge.
      return a.callout
        ? (fitCallout({ ...a, rect, callout: { ...a.callout, end: map(a.callout.end) } }) as T)
        : ({ ...a, rect } as T);
    default:
      return { ...a, rect } as T;
  }
}

/** Extra room around a line so arrow heads stay inside the annotation rectangle. */
function lineMargin(strokeWidth: number): number {
  return Math.max(strokeWidth * 4, 6);
}

/**
 * Computes the bounding rectangle implied by an annotation's geometry.
 *
 * @param annotation - Annotation whose geometry changed.
 * @returns The rectangle that encloses all strokes, vertices or quads.
 */
export function computeBounds(annotation: Annotation): PdfRect {
  switch (annotation.type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "squiggly":
      return annotation.quadPoints.length >= 8
        ? quadPointsBounds(annotation.quadPoints)
        : annotation.rect;
    case "ink": {
      const points = annotation.strokes.flat();
      return points.length > 0 ? boundsOf(points, annotation.strokeWidth / 2 + 1) : annotation.rect;
    }
    case "line":
      return boundsOf([annotation.start, annotation.end], lineMargin(annotation.strokeWidth));
    case "polygon":
    case "polyline":
      return annotation.vertices.length > 0
        ? boundsOf(annotation.vertices, annotation.strokeWidth / 2 + 1)
        : annotation.rect;
    default:
      return annotation.rect;
  }
}

/**
 * Tests whether a point hits an annotation. Strokes are hit along their path,
 * everything else anywhere inside the rectangle.
 *
 * @param annotation - Annotation to test.
 * @param point - Point in PDF user space.
 * @param tolerance - Hit distance in PDF units.
 * @returns True on a hit.
 */
export function hitTest(annotation: Annotation, point: Point, tolerance: number): boolean {
  switch (annotation.type) {
    case "ink":
      return annotation.strokes.some(
        (s) => distanceToPolyline(point, s) <= tolerance + annotation.strokeWidth / 2,
      );
    case "line":
      return (
        distanceToPolyline(point, [annotation.start, annotation.end]) <=
        tolerance + annotation.strokeWidth / 2
      );
    case "polyline":
      return (
        distanceToPolyline(point, annotation.vertices) <= tolerance + annotation.strokeWidth / 2
      );
    case "caret":
      // The struck-out text of a replace mark selects it too (AP3.3).
      return (
        rectContains(annotation.rect, point, tolerance) ||
        (annotation.replaced !== undefined &&
          rectContains(quadPointsBounds(annotation.replaced.quadPoints), point, tolerance))
      );
    case "freetext":
      return (
        rectContains(annotation.rect, point, tolerance) ||
        (annotation.callout !== undefined &&
          distanceToPolyline(point, leaderPoints(annotation.callout)) <= tolerance + 2)
      );
    default:
      return rectContains(annotation.rect, point, tolerance);
  }
}

/**
 * Erases the parts of free-hand strokes within a radius of a point, splitting
 * strokes where the eraser crosses them.
 *
 * @param strokes - Ink strokes.
 * @param point - Eraser centre in PDF user space.
 * @param radius - Eraser radius in PDF units.
 * @returns The remaining strokes; single leftover points are dropped.
 */
export function eraseStrokes(strokes: readonly Point[][], point: Point, radius: number): Point[][] {
  const result: Point[][] = [];
  for (const stroke of strokes) {
    let current: Point[] = [];
    for (const p of stroke) {
      if (Math.hypot(p.x - point.x, p.y - point.y) <= radius) {
        if (current.length > 1) result.push(current);
        current = [];
      } else {
        current.push(p);
      }
    }
    if (current.length > 1) result.push(current);
  }
  return result;
}

/**
 * Removes points that are closer than `minDistance` to their predecessor, so
 * free-hand strokes stay small without visibly changing shape.
 *
 * @param points - Raw pointer positions.
 * @param minDistance - Minimal distance between kept points.
 * @returns The simplified stroke, always keeping the first and last point.
 */
export function simplifyStroke(points: readonly Point[], minDistance: number): Point[] {
  if (points.length <= 2) return [...points];
  const kept: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const last = kept[kept.length - 1];
    if (Math.hypot(points[i].x - last.x, points[i].y - last.y) >= minDistance) kept.push(points[i]);
  }
  kept.push(points[points.length - 1]);
  return kept;
}
