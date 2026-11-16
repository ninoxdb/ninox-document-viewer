import { describe, expect, it } from "vitest";
import { makePageGeometry } from "../../tests/fixtures/annotationFactories";
import {
  boundsOf,
  clamp,
  distanceToPolyline,
  distanceToSegment,
  mapPoint,
  pageSpaceToPdf,
  pdfRectToPageSpace,
  pdfRectToView,
  pdfToView,
  quadPointsBounds,
  rectContains,
  rectFromPoints,
  rectsIntersect,
  totalRotation,
  viewSize,
  viewToPdf,
} from "./geometry";
import type { Rotation } from "./model/types";

describe("totalRotation", () => {
  it("adds base and user rotation", () => {
    expect(totalRotation({ baseRotation: 90, rotation: 90 })).toBe(180);
  });

  it("wraps sums of 360 and more back to 0..270", () => {
    expect(totalRotation({ baseRotation: 270, rotation: 180 })).toBe(90);
    expect(totalRotation({ baseRotation: 180, rotation: 180 })).toBe(0);
  });

  it("returns 0 when both rotations are 0", () => {
    expect(totalRotation({ baseRotation: 0, rotation: 0 })).toBe(0);
  });

  it("normalizes negative rotations from malformed input", () => {
    const page = { baseRotation: -90 as Rotation, rotation: 0 as Rotation };

    expect(totalRotation(page)).toBe(270);
  });
});

describe("viewSize", () => {
  it("scales the unrotated size", () => {
    expect(viewSize(makePageGeometry(), 2)).toEqual({ width: 400, height: 200 });
  });

  it("swaps width and height for quarter turns", () => {
    expect(viewSize(makePageGeometry({ rotation: 90 }), 1)).toEqual({ width: 100, height: 200 });
    expect(viewSize(makePageGeometry({ baseRotation: 270 }), 1)).toEqual({
      width: 100,
      height: 200,
    });
  });

  it("keeps orientation for a half turn", () => {
    expect(viewSize(makePageGeometry({ rotation: 180 }), 1)).toEqual({ width: 200, height: 100 });
  });

  it("returns a zero size at zoom 0", () => {
    expect(viewSize(makePageGeometry(), 0)).toEqual({ width: 0, height: 0 });
  });
});

describe("pdfToView", () => {
  const point = { x: 20, y: 30 };

  it("flips the y axis for an unrotated page", () => {
    expect(pdfToView(makePageGeometry(), 1, point)).toEqual({ x: 20, y: 70 });
  });

  it("applies the zoom factor", () => {
    expect(pdfToView(makePageGeometry(), 2, point)).toEqual({ x: 40, y: 140 });
  });

  it("rotates by 90 degrees clockwise", () => {
    expect(pdfToView(makePageGeometry({ rotation: 90 }), 1, point)).toEqual({ x: 30, y: 20 });
  });

  it("rotates by 180 degrees", () => {
    expect(pdfToView(makePageGeometry({ rotation: 180 }), 1, point)).toEqual({ x: 180, y: 30 });
  });

  it("rotates by 270 degrees clockwise", () => {
    expect(pdfToView(makePageGeometry({ rotation: 270 }), 1, point)).toEqual({ x: 70, y: 180 });
  });

  it("subtracts the view box origin", () => {
    const page = makePageGeometry({ originX: 10, originY: 20 });

    expect(pdfToView(page, 1, { x: 10, y: 20 })).toEqual({ x: 0, y: 100 });
  });
});

describe("viewToPdf", () => {
  it("flips the y axis for an unrotated page", () => {
    expect(viewToPdf(makePageGeometry(), 1, { x: 20, y: 70 })).toEqual({ x: 20, y: 30 });
  });

  it.each([0, 90, 180, 270] as const)(
    "inverts pdfToView at rotation %i with zoom and origin",
    (rotation) => {
      const page = makePageGeometry({ rotation, originX: 5, originY: -8 });
      const point = { x: 42, y: 17 };

      const view = pdfToView(page, 1.5, point);
      const back = viewToPdf(page, 1.5, view);

      expect(back.x).toBeCloseTo(point.x, 10);
      expect(back.y).toBeCloseTo(point.y, 10);
    },
  );

  it("maps the view origin to the top-left corner of the view box", () => {
    expect(viewToPdf(makePageGeometry({ originX: 10, originY: 20 }), 1, { x: 0, y: 0 })).toEqual({
      x: 10,
      y: 120,
    });
  });
});

describe("pdfRectToView", () => {
  it("returns the screen rectangle of an unrotated PDF rectangle", () => {
    expect(pdfRectToView(makePageGeometry(), 1, [10, 20, 50, 60])).toEqual({
      left: 10,
      top: 40,
      width: 40,
      height: 40,
    });
  });

  it("normalizes corners after a quarter turn", () => {
    expect(pdfRectToView(makePageGeometry({ rotation: 90 }), 2, [10, 20, 50, 30])).toEqual({
      left: 40,
      top: 20,
      width: 20,
      height: 80,
    });
  });

  it("returns a zero-size rectangle for a degenerate input", () => {
    expect(pdfRectToView(makePageGeometry(), 1, [10, 10, 10, 10])).toEqual({
      left: 10,
      top: 90,
      width: 0,
      height: 0,
    });
  });
});

describe("rectFromPoints", () => {
  it("orders the coordinates of two arbitrary corners", () => {
    expect(rectFromPoints({ x: 50, y: 10 }, { x: 5, y: 40 })).toEqual([5, 10, 50, 40]);
  });

  it("returns a zero-size rectangle for identical points", () => {
    expect(rectFromPoints({ x: 3, y: 3 }, { x: 3, y: 3 })).toEqual([3, 3, 3, 3]);
  });
});

describe("boundsOf", () => {
  it("encloses all points", () => {
    const points = [
      { x: 5, y: 9 },
      { x: -2, y: 4 },
      { x: 7, y: 1 },
    ];

    expect(boundsOf(points)).toEqual([-2, 1, 7, 9]);
  });

  it("grows the box by the margin on every side", () => {
    expect(boundsOf([{ x: 10, y: 10 }], 2)).toEqual([8, 8, 12, 12]);
  });

  it("throws a RangeError for an empty list", () => {
    expect(() => boundsOf([])).toThrow(RangeError);
  });
});

describe("quadPointsBounds", () => {
  it("returns the bounding box of several quads", () => {
    const quads = [0, 10, 20, 10, 0, 0, 20, 0, 5, 30, 40, 30, 5, 15, 40, 15];

    expect(quadPointsBounds(quads)).toEqual([0, 0, 40, 30]);
  });

  it("ignores a trailing odd coordinate", () => {
    expect(quadPointsBounds([1, 2, 3, 4, 99])).toEqual([1, 2, 3, 4]);
  });

  it("throws a RangeError for an empty list", () => {
    expect(() => quadPointsBounds([])).toThrow(RangeError);
  });
});

describe("rectContains", () => {
  const rect = [0, 0, 10, 10] as const;

  it("returns true for an interior point", () => {
    expect(rectContains(rect, { x: 5, y: 5 })).toBe(true);
  });

  it("returns true for a point on the edge", () => {
    expect(rectContains(rect, { x: 10, y: 0 })).toBe(true);
  });

  it("returns false for an outside point", () => {
    expect(rectContains(rect, { x: 11, y: 5 })).toBe(false);
    expect(rectContains(rect, { x: 5, y: -1 })).toBe(false);
  });

  it("accepts points within the tolerance", () => {
    expect(rectContains(rect, { x: 12, y: -2 }, 2)).toBe(true);
  });
});

describe("rectsIntersect", () => {
  it("returns true for overlapping rectangles", () => {
    expect(rectsIntersect([0, 0, 10, 10], [5, 5, 15, 15])).toBe(true);
  });

  it("returns true for rectangles touching at an edge", () => {
    expect(rectsIntersect([0, 0, 10, 10], [10, 0, 20, 10])).toBe(true);
  });

  it("returns false for disjoint rectangles", () => {
    expect(rectsIntersect([0, 0, 10, 10], [11, 0, 20, 10])).toBe(false);
    expect(rectsIntersect([0, 0, 10, 10], [0, 11, 10, 20])).toBe(false);
  });
});

describe("distanceToSegment", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 10, y: 0 };

  it("returns the perpendicular distance inside the segment", () => {
    expect(distanceToSegment({ x: 5, y: 3 }, a, b)).toBe(3);
  });

  it("returns the distance to the nearest end beyond the segment", () => {
    expect(distanceToSegment({ x: 13, y: 4 }, a, b)).toBe(5);
    expect(distanceToSegment({ x: -3, y: -4 }, a, b)).toBe(5);
  });

  it("treats a zero-length segment as a point", () => {
    expect(distanceToSegment({ x: 3, y: 4 }, a, a)).toBe(5);
  });
});

describe("distanceToPolyline", () => {
  it("returns Infinity for an empty polyline", () => {
    expect(distanceToPolyline({ x: 0, y: 0 }, [])).toBe(Infinity);
  });

  it("measures to the single vertex of a one-point polyline", () => {
    expect(distanceToPolyline({ x: 3, y: 4 }, [{ x: 0, y: 0 }])).toBe(5);
  });

  it("returns the distance to the nearest segment", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];

    expect(distanceToPolyline({ x: 12, y: 5 }, points)).toBe(2);
  });
});

describe("mapPoint", () => {
  it("keeps the relative position inside the target rectangle", () => {
    expect(mapPoint({ x: 5, y: 5 }, [0, 0, 10, 10], [100, 200, 120, 240])).toEqual({
      x: 110,
      y: 220,
    });
  });

  it("does not divide by zero for a degenerate source rectangle", () => {
    expect(mapPoint({ x: 0, y: 0 }, [0, 0, 0, 0], [10, 10, 20, 20])).toEqual({ x: 10, y: 10 });
  });
});

describe("clamp", () => {
  it("returns values inside the range unchanged", () => {
    expect(clamp(5, 0, 10)).toBe(5);
  });

  it("limits values below the minimum", () => {
    expect(clamp(-1, 0, 10)).toBe(0);
  });

  it("limits values above the maximum", () => {
    expect(clamp(11, 0, 10)).toBe(10);
  });

  it("keeps the bounds themselves", () => {
    expect(clamp(0, 0, 10)).toBe(0);
    expect(clamp(10, 0, 10)).toBe(10);
  });
});

describe("pageSpaceToPdf", () => {
  it("flips y and divides by zoom", () => {
    expect(pageSpaceToPdf({ height: 100 }, 2, { x: 40, y: 20 })).toEqual({ x: 20, y: 90 });
  });

  it("adds the view box origin", () => {
    expect(pageSpaceToPdf({ height: 100, originX: 5, originY: 7 }, 1, { x: 0, y: 0 })).toEqual({
      x: 5,
      y: 107,
    });
  });
});

describe("pdfRectToPageSpace", () => {
  it("converts to top-left based pixels at the zoom factor", () => {
    expect(pdfRectToPageSpace({ height: 100 }, 2, [10, 20, 30, 60])).toEqual({
      left: 20,
      top: 80,
      width: 40,
      height: 80,
    });
  });

  it("subtracts the view box origin", () => {
    expect(
      pdfRectToPageSpace({ height: 100, originX: 10, originY: 10 }, 1, [10, 10, 20, 110]),
    ).toEqual({ left: 0, top: 0, width: 10, height: 100 });
  });

  it("inverts pageSpaceToPdf for the top-left corner", () => {
    const page = { height: 100, originX: 3, originY: 4 };

    const view = pdfRectToPageSpace(page, 1.5, [20, 30, 40, 50]);
    const corner = pageSpaceToPdf(page, 1.5, { x: view.left, y: view.top });

    expect(corner.x).toBeCloseTo(20, 10);
    expect(corner.y).toBeCloseTo(50, 10);
  });
});
