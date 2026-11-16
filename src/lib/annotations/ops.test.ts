import { describe, expect, it } from "vitest";
import { makeLine, makePoly, makeTextMarkup } from "../../../tests/fixtures/annotationFactories";
import { makeAnnotation, makeInk, makeSquare } from "../../../tests/fixtures/factories";
import type { CaretAnnotation, FreeTextAnnotation } from "../model/types";
import {
  computeBounds,
  eraseStrokes,
  fitCallout,
  hitTest,
  moveCalloutBox,
  outerRect,
  resizeAnnotation,
  simplifyStroke,
  translateAnnotation,
} from "./ops";

const MARKUP_TYPES = ["highlight", "underline", "strikeout", "squiggly"] as const;
const POLY_TYPES = ["polygon", "polyline"] as const;

describe("translateAnnotation", () => {
  it("moves the rectangle of a shape", () => {
    const square = makeSquare({ rect: [0, 0, 10, 10] });

    const moved = translateAnnotation(square, 5, -3);

    expect(moved.rect).toEqual([5, -3, 15, 7]);
  });

  it.each(MARKUP_TYPES)("moves x and y quad point coordinates of %s markup", (type) => {
    const markup = makeTextMarkup({ type });

    const moved = translateAnnotation(markup, 10, 1);

    expect(moved.quadPoints).toEqual([110, 121, 210, 121, 110, 101, 210, 101]);
    expect(moved.rect).toEqual([110, 101, 210, 121]);
  });

  it("moves every point of every ink stroke", () => {
    const ink = makeInk({ strokes: [[{ x: 1, y: 2 }], [{ x: 3, y: 4 }]] });

    const moved = translateAnnotation(ink, 1, 1);

    expect(moved.strokes).toEqual([[{ x: 2, y: 3 }], [{ x: 4, y: 5 }]]);
  });

  it("moves both end points of a line", () => {
    const moved = translateAnnotation(makeLine(), 0, 5);

    expect(moved.start).toEqual({ x: 10, y: 15 });
    expect(moved.end).toEqual({ x: 110, y: 15 });
  });

  it.each(POLY_TYPES)("moves the vertices of a %s", (type) => {
    const moved = translateAnnotation(makePoly({ type }), -1, 0);

    expect(moved.vertices).toEqual([
      { x: -1, y: 0 },
      { x: 99, y: 0 },
      { x: 99, y: 100 },
    ]);
  });

  it("returns an equal copy for a zero offset without mutating the input", () => {
    const line = makeLine();

    const moved = translateAnnotation(line, 0, 0);

    expect(moved).toEqual(line);
    expect(moved).not.toBe(line);
  });
});

describe("resizeAnnotation", () => {
  it("replaces the rectangle of a shape", () => {
    const resized = resizeAnnotation(makeSquare({ rect: [0, 0, 10, 10] }), [0, 0, 20, 30]);

    expect(resized.rect).toEqual([0, 0, 20, 30]);
  });

  it.each(MARKUP_TYPES)("scales the quad points of %s markup", (type) => {
    const markup = makeTextMarkup({
      type,
      rect: [0, 0, 10, 10],
      quadPoints: [0, 10, 10, 10, 0, 0, 10, 0],
    });

    const resized = resizeAnnotation(markup, [0, 0, 20, 20]);

    expect(resized.quadPoints).toEqual([0, 20, 20, 20, 0, 0, 20, 0]);
  });

  it("scales ink stroke points", () => {
    const ink = makeInk({ rect: [0, 0, 10, 10], strokes: [[{ x: 5, y: 5 }]] });

    const resized = resizeAnnotation(ink, [0, 0, 100, 50]);

    expect(resized.strokes).toEqual([[{ x: 50, y: 25 }]]);
  });

  it("scales line end points", () => {
    const line = makeLine({ rect: [0, 0, 10, 10], start: { x: 0, y: 0 }, end: { x: 10, y: 10 } });

    const resized = resizeAnnotation(line, [10, 10, 30, 30]);

    expect(resized.start).toEqual({ x: 10, y: 10 });
    expect(resized.end).toEqual({ x: 30, y: 30 });
  });

  it.each(POLY_TYPES)("scales the vertices of a %s", (type) => {
    const resized = resizeAnnotation(makePoly({ type }), [0, 0, 50, 50]);

    expect(resized.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ]);
  });
});

describe("computeBounds", () => {
  it.each(MARKUP_TYPES)("encloses the quads of %s markup", (type) => {
    const markup = makeTextMarkup({ type, rect: [0, 0, 1, 1] });

    expect(computeBounds(markup)).toEqual([100, 100, 200, 120]);
  });

  it("keeps the rectangle of text markup with fewer than one full quad", () => {
    const markup = makeTextMarkup({ rect: [1, 2, 3, 4], quadPoints: [1, 2, 3] });

    expect(computeBounds(markup)).toEqual([1, 2, 3, 4]);
  });

  it("encloses ink strokes with half the stroke width plus one", () => {
    const ink = makeInk({ strokeWidth: 4, strokes: [[{ x: 10, y: 10 }], [{ x: 20, y: 30 }]] });

    expect(computeBounds(ink)).toEqual([7, 7, 23, 33]);
  });

  it("keeps the rectangle of ink without points", () => {
    const ink = makeInk({ rect: [1, 1, 2, 2], strokes: [] });

    expect(computeBounds(ink)).toEqual([1, 1, 2, 2]);
  });

  it("leaves room for arrow heads around lines", () => {
    expect(computeBounds(makeLine({ strokeWidth: 2 }))).toEqual([2, 2, 118, 18]);
  });

  it("uses a minimum line margin of 6 for thin lines", () => {
    expect(computeBounds(makeLine({ strokeWidth: 1 }))).toEqual([4, 4, 116, 16]);
  });

  it.each(POLY_TYPES)("encloses the vertices of a %s", (type) => {
    expect(computeBounds(makePoly({ type, strokeWidth: 2 }))).toEqual([-2, -2, 102, 102]);
  });

  it("keeps the rectangle of a polygon without vertices", () => {
    expect(computeBounds(makePoly({ rect: [5, 5, 6, 6], vertices: [] }))).toEqual([5, 5, 6, 6]);
  });

  it("returns the rectangle of other annotation types", () => {
    expect(computeBounds(makeSquare({ rect: [1, 2, 3, 4] }))).toEqual([1, 2, 3, 4]);
  });
});

describe("hitTest", () => {
  it("hits ink near a stroke within tolerance plus half the stroke width", () => {
    const ink = makeInk({
      strokeWidth: 2,
      strokes: [
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
      ],
    });

    expect(hitTest(ink, { x: 50, y: 4 }, 3)).toBe(true);
    expect(hitTest(ink, { x: 50, y: 4.1 }, 3)).toBe(false);
  });

  it("does not hit ink inside its rectangle but away from the strokes", () => {
    const ink = makeInk();

    expect(hitTest(ink, { x: 55, y: 15 }, 1)).toBe(false);
  });

  it("hits a line along its path only", () => {
    const line = makeLine();

    expect(hitTest(line, { x: 60, y: 12 }, 1)).toBe(true);
    expect(hitTest(line, { x: 60, y: 20 }, 1)).toBe(false);
  });

  it("hits a polyline along its segments only", () => {
    const polyline = makePoly();

    expect(hitTest(polyline, { x: 100, y: 50 }, 0)).toBe(true);
    expect(hitTest(polyline, { x: 50, y: 50 }, 0)).toBe(false);
  });

  it("hits a polygon anywhere inside its rectangle", () => {
    expect(hitTest(makePoly({ type: "polygon" }), { x: 50, y: 50 }, 0)).toBe(true);
  });

  it("hits other annotations within the tolerance around the rectangle", () => {
    const square = makeSquare({ rect: [0, 0, 10, 10] });

    expect(hitTest(square, { x: 12, y: 5 }, 2)).toBe(true);
    expect(hitTest(square, { x: 12, y: 5 }, 0)).toBe(false);
  });
});

describe("eraseStrokes", () => {
  const stroke = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 20, y: 0 },
    { x: 30, y: 0 },
    { x: 40, y: 0 },
  ];

  it("splits a stroke where the eraser crosses it", () => {
    const result = eraseStrokes([stroke], { x: 20, y: 0 }, 1);

    expect(result).toEqual([stroke.slice(0, 2), stroke.slice(3)]);
  });

  it("drops single leftover points", () => {
    const result = eraseStrokes([stroke], { x: 10, y: 0 }, 1);

    expect(result).toEqual([stroke.slice(2)]);
  });

  it("keeps strokes outside the radius unchanged", () => {
    expect(eraseStrokes([stroke], { x: 100, y: 100 }, 5)).toEqual([stroke]);
  });

  it("removes a stroke that lies completely inside the radius", () => {
    expect(eraseStrokes([stroke], { x: 20, y: 0 }, 50)).toEqual([]);
  });

  it("returns no strokes for empty input", () => {
    expect(eraseStrokes([], { x: 0, y: 0 }, 1)).toEqual([]);
  });
});

describe("simplifyStroke", () => {
  it("returns a copy of strokes with two or fewer points", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0.1, y: 0 },
    ];

    const result = simplifyStroke(points, 5);

    expect(result).toEqual(points);
    expect(result).not.toBe(points);
  });

  it("returns an empty array for an empty stroke", () => {
    expect(simplifyStroke([], 1)).toEqual([]);
  });

  it("removes points closer than the minimum distance but keeps first and last", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 5, y: 0 },
      { x: 6, y: 0 },
      { x: 6.5, y: 0 },
    ];

    expect(simplifyStroke(points, 4)).toEqual([
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 6.5, y: 0 },
    ]);
  });

  it("keeps every point when the minimum distance is 0", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];

    expect(simplifyStroke(points, 0)).toHaveLength(3);
  });
});

describe("callout and caret geometry (spec AP2.3, AP3.3)", () => {
  const callout = makeAnnotation<FreeTextAnnotation>({
    type: "freetext",
    rect: [200, 200, 300, 230],
    borderWidth: 1,
    callout: {
      tip: { x: 100, y: 100 },
      knee: { x: 180, y: 215 },
      end: { x: 200, y: 215 },
      lineEnd: "OpenArrow",
      rd: [0, 0, 0, 0],
    },
  });

  it("fitCallout grows /RD so the outer rect holds the leader line", () => {
    expect(outerRect(fitCallout(callout))).toEqual([94, 94, 300, 230]);
  });

  it("moveCalloutBox keeps the tip and moves box, knee and end", () => {
    const moved = moveCalloutBox(callout, 10, 5);
    expect(moved.rect).toEqual([210, 205, 310, 235]);
    expect(moved.callout?.tip).toEqual({ x: 100, y: 100 });
    expect(moved.callout?.knee).toEqual({ x: 190, y: 220 });
  });

  it("translateAnnotation moves the struck-out text of a replace mark, and a plain caret only its box", () => {
    const caret = makeAnnotation<CaretAnnotation>({
      type: "caret",
      rect: [200, 400, 208, 412],
      symbol: "None",
      rd: [0, 0, 0, 0],
      replaced: { quadPoints: [100, 412, 200, 412, 100, 400, 200, 400] },
    });

    const replace = translateAnnotation(caret, 10, -5) as CaretAnnotation;
    expect(replace.rect).toEqual([210, 395, 218, 407]);
    expect(replace.replaced?.quadPoints).toEqual([110, 407, 210, 407, 110, 395, 210, 395]);

    const plain = translateAnnotation({ ...caret, replaced: undefined }, 10, -5) as CaretAnnotation;
    expect(plain.rect).toEqual([210, 395, 218, 407]);
    expect(plain.replaced).toBeUndefined();
  });

  it("hits a callout on its leader line and a replace mark on its struck-out text", () => {
    expect(hitTest(callout, { x: 140, y: 157 }, 1)).toBe(true);
    const caret = makeAnnotation<CaretAnnotation>({
      type: "caret",
      rect: [200, 400, 208, 412],
      symbol: "None",
      rd: [0, 0, 0, 0],
      replaced: { quadPoints: [100, 412, 200, 412, 100, 400, 200, 400] },
    });
    expect(hitTest(caret, { x: 150, y: 406 }, 0)).toBe(true);
    expect(hitTest({ ...caret, replaced: undefined }, { x: 150, y: 406 }, 0)).toBe(false);
  });
});
