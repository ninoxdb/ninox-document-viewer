import { describe, expect, it } from "vitest";
import {
  PX_PER_PT,
  SAFE_CANVAS_LIMITS,
  cssLengthToPoints,
  findSafeBreaks,
  fitRasterScale,
  parsePageSize,
  planPageSlices,
} from "./pageGeometry";

describe("cssLengthToPoints", () => {
  it.each([
    ["595.30pt", 595.3],
    ["96px", 72],
    ["1in", 72],
    ["2.54cm", 72],
    ["25.4mm", 72],
    ["101.6q", 72],
    ["1pc", 12],
    [" 12PT ", 12],
    [".5in", 36],
    ["1e1pt", 10],
    ["-3pt", -3],
    ["0", 0],
  ])("converts %s", (value, expected) => {
    expect(cssLengthToPoints(value)).toBeCloseTo(expected, 6);
  });

  it.each([[""], ["50%"], ["2em"], ["auto"], ["pt"], [null], [undefined]])(
    "returns null for %s",
    (value) => {
      expect(cssLengthToPoints(value)).toBeNull();
    },
  );
});

describe("parsePageSize", () => {
  it("reads docx-preview's width and min-height", () => {
    expect(parsePageSize("612.00pt", "792.00pt")).toEqual({ widthPt: 612, heightPt: 792 });
  });

  it("returns null when a value is missing, zero or negative", () => {
    expect(parsePageSize("", "792pt")).toBeNull();
    expect(parsePageSize("612pt", "")).toBeNull();
    expect(parsePageSize("0", "792pt")).toBeNull();
    expect(parsePageSize("612pt", "-1pt")).toBeNull();
  });
});

describe("PX_PER_PT", () => {
  it("is 96/72", () => {
    expect(PX_PER_PT).toBeCloseTo(4 / 3);
  });
});

describe("fitRasterScale", () => {
  it("returns the requested scale when it fits", () => {
    expect(fitRasterScale(794, 1123, 2)).toBe(2);
  });

  it("limits the scale by total pixel count", () => {
    const scale = fitRasterScale(1000, 1000, 10, { maxPixels: 4_000_000, maxDimension: 100_000 });

    expect(scale).toBeCloseTo(2);
  });

  it("limits the scale by the longest side", () => {
    expect(fitRasterScale(100, 2000, 10, SAFE_CANVAS_LIMITS)).toBeCloseTo(16_384 / 2000);
    expect(fitRasterScale(4000, 10, 10, SAFE_CANVAS_LIMITS)).toBeCloseTo(16_384 / 4000);
  });

  it.each([
    [0, 10, 2],
    [10, -1, 2],
    [10, 10, 0],
    [10, 10, Number.NaN],
    [Number.POSITIVE_INFINITY, 10, 2],
  ])("throws for invalid input (%s, %s, %s)", (width, height, scale) => {
    expect(() => fitRasterScale(width, height, scale)).toThrow(RangeError);
  });
});

describe("planPageSlices", () => {
  const page = { pageHeight: 1000, marginTop: 100, marginBottom: 100 };

  it("returns one slice when the content fits", () => {
    expect(planPageSlices({ ...page, contentHeight: 1000, breakCandidates: [500] })).toEqual([
      { sourceTop: 0, sourceHeight: 1000, targetTop: 0 },
    ]);
  });

  it("ignores sub-pixel overflow", () => {
    expect(planPageSlices({ ...page, contentHeight: 1000.6, breakCandidates: [] })).toHaveLength(1);
  });

  it("cuts at the latest break candidate that fits and re-applies the top margin", () => {
    const slices = planPageSlices({
      ...page,
      contentHeight: 1500,
      breakCandidates: [850, 300, 920],
    });

    expect(slices).toEqual([
      { sourceTop: 0, sourceHeight: 850, targetTop: 0 },
      { sourceTop: 850, sourceHeight: 650, targetTop: 100 },
    ]);
  });

  it("cuts hard when no candidate fills at least half the usable area", () => {
    const slices = planPageSlices({ ...page, contentHeight: 1500, breakCandidates: [200, 950] });

    expect(slices[0]).toEqual({ sourceTop: 0, sourceHeight: 900, targetTop: 0 });
    expect(slices[1]).toEqual({ sourceTop: 900, sourceHeight: 600, targetTop: 100 });
  });

  it("produces as many slices as needed for very tall content", () => {
    const slices = planPageSlices({ ...page, contentHeight: 5000, breakCandidates: [] });

    expect(slices.map((s) => s.sourceTop)).toEqual([0, 900, 1700, 2500, 3300, 4100]);
    expect(slices.at(-1)).toEqual({ sourceTop: 4100, sourceHeight: 900, targetTop: 100 });
  });

  it("drops margins that do not fit on the page", () => {
    const slices = planPageSlices({
      contentHeight: 250,
      pageHeight: 100,
      marginTop: 60,
      marginBottom: 60,
      breakCandidates: [],
    });

    expect(slices).toEqual([
      { sourceTop: 0, sourceHeight: 100, targetTop: 0 },
      { sourceTop: 100, sourceHeight: 100, targetTop: 0 },
      { sourceTop: 200, sourceHeight: 50, targetTop: 0 },
    ]);
  });

  it("treats negative margins as zero", () => {
    const slices = planPageSlices({
      contentHeight: 150,
      pageHeight: 100,
      marginTop: -10,
      marginBottom: -10,
      breakCandidates: [],
    });

    expect(slices).toEqual([
      { sourceTop: 0, sourceHeight: 100, targetTop: 0 },
      { sourceTop: 100, sourceHeight: 50, targetTop: 0 },
    ]);
  });

  it("returns a zero-height slice for empty content", () => {
    expect(planPageSlices({ ...page, contentHeight: 0, breakCandidates: [] })).toEqual([
      { sourceTop: 0, sourceHeight: 0, targetTop: 0 },
    ]);
  });

  it("throws for a non-positive page height", () => {
    expect(() =>
      planPageSlices({ ...page, pageHeight: 0, contentHeight: 10, breakCandidates: [] }),
    ).toThrow(RangeError);
  });
});

describe("findSafeBreaks", () => {
  it("returns the bottoms of stacked lines", () => {
    expect(
      findSafeBreaks([
        { top: 20, bottom: 30 },
        { top: 0, bottom: 10 },
        { top: 10, bottom: 20 },
      ]),
    ).toEqual([10, 20, 30]);
  });

  it("skips bottoms straddled by a taller box on the same line", () => {
    const boxes = [
      { top: 0, bottom: 12 }, // small text
      { top: 0, bottom: 20 }, // large text on the same line
      { top: 20, bottom: 30 },
    ];

    expect(findSafeBreaks(boxes)).toEqual([20, 30]);
  });

  it("treats a table row as atomic", () => {
    const boxes = [
      { top: 0, bottom: 100 }, // row
      { top: 0, bottom: 20 }, // line in cell 1
      { top: 20, bottom: 40 },
      { top: 100, bottom: 120 },
    ];

    expect(findSafeBreaks(boxes)).toEqual([100, 120]);
  });

  it("ignores empty boxes and returns nothing for no input", () => {
    expect(findSafeBreaks([{ top: 5, bottom: 5 }])).toEqual([]);
    expect(findSafeBreaks([])).toEqual([]);
  });
});
