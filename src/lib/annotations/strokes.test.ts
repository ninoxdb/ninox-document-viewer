import { describe, expect, it } from "vitest";
import { normalizeStrokes } from "./strokes";

describe("normalizeStrokes", () => {
  it("maps strokes to the unit square of their bounding box", () => {
    const strokes = [
      [
        { x: 10, y: 20 },
        { x: 30, y: 60 },
      ],
    ];

    const result = normalizeStrokes(strokes, 0);

    expect(result.strokes).toEqual([
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    ]);
    expect(result.aspectRatio).toBe(0.5);
  });

  it("uses the bounding box of all strokes together", () => {
    const strokes = [[{ x: 0, y: 0 }], [{ x: 40, y: 20 }]];

    const result = normalizeStrokes(strokes, 0);

    expect(result.strokes).toEqual([[{ x: 0, y: 0 }], [{ x: 1, y: 1 }]]);
    expect(result.aspectRatio).toBe(2);
  });

  it("adds the padding on every side of the box", () => {
    const strokes = [
      [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
      ],
    ];

    const result = normalizeStrokes(strokes, 5);

    expect(result.strokes).toEqual([
      [
        { x: 5 / 30, y: 0.5 },
        { x: 25 / 30, y: 0.5 },
      ],
    ]);
    expect(result.aspectRatio).toBe(3);
  });

  it("keeps a single point finite by using a minimum box size of 1", () => {
    const result = normalizeStrokes([[{ x: 7, y: 9 }]], 0);

    expect(result.strokes).toEqual([[{ x: 0, y: 0 }]]);
    expect(result.aspectRatio).toBe(1);
  });

  it("uses a minimum height of 1 for a horizontal line without padding", () => {
    const strokes = [
      [
        { x: 0, y: 4 },
        { x: 10, y: 4 },
      ],
    ];

    const result = normalizeStrokes(strokes, 0);

    expect(result.strokes).toEqual([
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    ]);
    expect(result.aspectRatio).toBe(10);
  });

  it("keeps empty strokes as empty arrays", () => {
    const result = normalizeStrokes([[], [{ x: 1, y: 1 }]], 0);

    expect(result.strokes).toEqual([[], [{ x: 0, y: 0 }]]);
  });

  it("does not modify the input strokes", () => {
    const strokes = [[{ x: 5, y: 5 }]];

    normalizeStrokes(strokes, 2);

    expect(strokes).toEqual([[{ x: 5, y: 5 }]]);
  });
});
