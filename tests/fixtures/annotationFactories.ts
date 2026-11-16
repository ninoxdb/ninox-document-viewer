import type { CreationContext } from "../../src/lib/annotations/create";
import type { Quad } from "../../src/lib/annotations/paths";
import type {
  LineAnnotation,
  PageRef,
  PolyAnnotation,
  TextMarkupAnnotation,
} from "../../src/lib/model/types";
import type { ToolStyle } from "../../src/lib/tools";
import { makeAnnotation } from "./factories";

/** Tool style with neutral defaults; override only what a test cares about. */
export function makeToolStyle(overrides: Partial<ToolStyle> = {}): ToolStyle {
  return {
    color: "#E44234",
    fillColor: null,
    opacity: 1,
    strokeWidth: 2,
    dash: [],
    font: { family: "Helvetica", size: 12, bold: false, italic: false },
    textColor: "#1F2937",
    ...overrides,
  };
}

/** Creation context for "Test User" on `page-1` at a fixed instant. */
export function makeCreationContext(overrides: Partial<CreationContext> = {}): CreationContext {
  return {
    pageId: "page-1",
    author: "Test User",
    now: "2026-01-01T10:00:00.000Z",
    ...overrides,
  };
}

/** Highlight with one quad covering `[100, 100, 200, 120]`. */
export function makeTextMarkup(
  overrides: Partial<TextMarkupAnnotation> = {},
): TextMarkupAnnotation {
  return makeAnnotation<TextMarkupAnnotation>({
    type: "highlight",
    rect: [100, 100, 200, 120],
    quadPoints: [100, 120, 200, 120, 100, 100, 200, 100],
    ...overrides,
  });
}

/** Line from (10, 10) to (110, 10) without line endings. */
export function makeLine(overrides: Partial<LineAnnotation> = {}): LineAnnotation {
  return makeAnnotation<LineAnnotation>({
    type: "line",
    rect: [10, 10, 110, 10],
    start: { x: 10, y: 10 },
    end: { x: 110, y: 10 },
    strokeWidth: 2,
    lineStart: "None",
    lineEnd: "None",
    dash: [],
    fillColor: null,
    ...overrides,
  });
}

/** Open polyline through (0, 0), (100, 0), (100, 100). */
export function makePoly(overrides: Partial<PolyAnnotation> = {}): PolyAnnotation {
  return makeAnnotation<PolyAnnotation>({
    type: "polyline",
    rect: [0, 0, 100, 100],
    vertices: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ],
    strokeWidth: 2,
    fillColor: null,
    dash: [],
    ...overrides,
  });
}

/** Axis-aligned quad spanning `[x1, y1, x2, y2]` in PDF space (y up). */
export function makeQuad(x1: number, y1: number, x2: number, y2: number): Quad {
  return {
    tl: { x: x1, y: y2 },
    tr: { x: x2, y: y2 },
    bl: { x: x1, y: y1 },
    br: { x: x2, y: y1 },
  };
}

/** Page geometry for coordinate conversions: 200 x 100 units, no rotation, origin 0. */
export function makePageGeometry(
  overrides: Partial<
    Pick<PageRef, "width" | "height" | "baseRotation" | "rotation" | "originX" | "originY">
  > = {},
): Pick<PageRef, "width" | "height" | "baseRotation" | "rotation" | "originX" | "originY"> {
  return { width: 200, height: 100, baseRotation: 0, rotation: 0, ...overrides };
}
