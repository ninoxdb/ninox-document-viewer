import { describe, expect, it } from "vitest";
import { makeBox } from "../../tests/fixtures/libFactories";
import { mergeLineBoxes, rectsToQuadPoints } from "./textSelection";

describe("mergeLineBoxes", () => {
  it("merges adjacent boxes on the same line into one box", () => {
    const boxes = [makeBox(10, 100, 40, 12), makeBox(52, 101, 30, 12)];

    const lines = mergeLineBoxes(boxes);

    expect(lines).toEqual([{ left: 10, top: 100, right: 82, bottom: 113 }]);
  });

  it("returns one box per line, sorted top to bottom", () => {
    const boxes = [makeBox(10, 120, 50, 12), makeBox(10, 100, 50, 12)];

    const lines = mergeLineBoxes(boxes);

    expect(lines).toEqual([makeBox(10, 100, 50, 12), makeBox(10, 120, 50, 12)]);
  });

  it("keeps boxes on the same line apart when the gap is large", () => {
    const boxes = [makeBox(10, 100, 20, 10), makeBox(200, 100, 20, 10)];

    expect(mergeLineBoxes(boxes)).toHaveLength(2);
  });

  it("merges a box that lies left of the existing line", () => {
    const boxes = [makeBox(50, 100, 20, 10), makeBox(30, 100, 18, 10)];

    expect(mergeLineBoxes(boxes)).toEqual([{ left: 30, top: 100, right: 70, bottom: 110 }]);
  });

  it("drops boxes thinner than the minimum size", () => {
    const boxes = [makeBox(10, 100, 0.5, 12), makeBox(10, 120, 50, 0), makeBox(10, 140, 50, 12)];

    expect(mergeLineBoxes(boxes)).toEqual([makeBox(10, 140, 50, 12)]);
  });

  it("uses a custom minimum size", () => {
    const boxes = [makeBox(10, 100, 3, 12)];

    expect(mergeLineBoxes(boxes, 5)).toEqual([]);
  });

  it("returns an empty list for no boxes", () => {
    expect(mergeLineBoxes([])).toEqual([]);
  });

  it("does not modify the input boxes", () => {
    const first = makeBox(10, 100, 40, 12);
    const boxes = [first, makeBox(52, 100, 30, 12)];

    mergeLineBoxes(boxes);

    expect(first).toEqual(makeBox(10, 100, 40, 12));
  });
});

describe("rectsToQuadPoints", () => {
  it("converts each rectangle to TL, TR, BL, BR points", () => {
    const quads = rectsToQuadPoints([[10, 20, 30, 40]]);

    expect(quads).toEqual([10, 40, 30, 40, 10, 20, 30, 20]);
  });

  it("concatenates the quads of several rectangles", () => {
    const quads = rectsToQuadPoints([
      [0, 0, 1, 1],
      [2, 2, 3, 3],
    ]);

    expect(quads).toEqual([0, 1, 1, 1, 0, 0, 1, 0, 2, 3, 3, 3, 2, 2, 3, 2]);
  });

  it("returns an empty list for no rectangles", () => {
    expect(rectsToQuadPoints([])).toEqual([]);
  });
});
