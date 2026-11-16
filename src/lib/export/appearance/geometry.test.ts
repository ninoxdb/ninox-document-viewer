import { describe, expect, it } from "vitest";
import { boundsOf, distance, insetRect, lerp, normalizeRect, quadsOf, unionRect } from "./geometry";

describe("boundsOf", () => {
  it("returns the bounding box grown by the margin", () => {
    expect(
      boundsOf(
        [
          { x: 1, y: 5 },
          { x: 3, y: 2 },
        ],
        1,
      ),
    ).toEqual([0, 1, 4, 6]);
  });
});

describe("unionRect", () => {
  it("covers both rectangles", () => {
    expect(unionRect([0, 0, 1, 1], [2, -1, 3, 0.5])).toEqual([0, -1, 3, 1]);
  });
});

describe("normalizeRect", () => {
  it("orders the corners", () => {
    expect(normalizeRect([5, 6, 1, 2])).toEqual([1, 2, 5, 6]);
  });
});

describe("insetRect", () => {
  it("shrinks every side but not below zero size", () => {
    expect(insetRect([0, 0, 10, 4], 1)).toEqual([1, 1, 9, 3]);
    expect(insetRect([0, 0, 10, 4], 5)).toEqual([5, 2, 5, 2]);
  });
});

describe("quadsOf", () => {
  it("splits quad points in Acrobat order and drops incomplete groups", () => {
    expect(quadsOf([0, 10, 5, 10, 0, 0, 5, 0, 1])).toEqual([
      { tl: { x: 0, y: 10 }, tr: { x: 5, y: 10 }, bl: { x: 0, y: 0 }, br: { x: 5, y: 0 } },
    ]);
  });
});

describe("lerp", () => {
  it("interpolates between points", () => {
    expect(lerp({ x: 0, y: 0 }, { x: 10, y: 20 }, 0.25)).toEqual({ x: 2.5, y: 5 });
  });
});

describe("distance", () => {
  it("measures the euclidean distance", () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});
