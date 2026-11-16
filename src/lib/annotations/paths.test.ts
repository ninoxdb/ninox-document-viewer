import { describe, expect, it } from "vitest";
import { makeQuad } from "../../../tests/fixtures/annotationFactories";
import type { LineEnding } from "../model/types";
import {
  lineEndingPath,
  quadLine,
  quadPath,
  smoothPath,
  squigglyPath,
  toQuads,
  wrapText,
} from "./paths";

describe("toQuads", () => {
  it("splits a flat list in TL, TR, BL, BR order", () => {
    const quads = toQuads([0, 10, 20, 10, 0, 0, 20, 0]);

    expect(quads).toEqual([makeQuad(0, 0, 20, 10)]);
  });

  it("returns one quad per 8 numbers", () => {
    expect(toQuads(new Array<number>(16).fill(1))).toHaveLength(2);
  });

  it("ignores a trailing incomplete quad", () => {
    expect(toQuads([0, 10, 20, 10, 0, 0, 20, 0, 1, 2, 3])).toHaveLength(1);
  });

  it("returns no quads for an empty list", () => {
    expect(toQuads([])).toEqual([]);
  });
});

describe("quadPath", () => {
  it("draws a closed polygon TL, TR, BR, BL", () => {
    expect(quadPath(makeQuad(0, 0, 20, 10))).toBe("M0 10L20 10L20 0L0 0Z");
  });

  it("rounds coordinates to two decimals", () => {
    expect(quadPath(makeQuad(0.123, 0, 1, 1.006))).toBe("M0.12 1.01L1 1.01L1 0L0.12 0Z");
  });
});

describe("quadLine", () => {
  const quad = makeQuad(0, 0, 20, 10);

  it("returns the bottom edge at position 0", () => {
    expect(quadLine(quad, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
    ]);
  });

  it("returns the middle line at position 0.5", () => {
    expect(quadLine(quad, 0.5)).toEqual([
      { x: 0, y: 5 },
      { x: 20, y: 5 },
    ]);
  });

  it("returns the top edge at position 1", () => {
    expect(quadLine(quad, 1)).toEqual([
      { x: 0, y: 10 },
      { x: 20, y: 10 },
    ]);
  });
});

describe("squigglyPath", () => {
  it("zig-zags along the bottom with an amplitude of 8 % of the height", () => {
    const path = squigglyPath(makeQuad(0, 0, 100, 25));

    expect(path).toBe(
      "M0 2L4 4L8 2L12 4L16 2L20 4L24 2L28 4L32 2L36 4L40 2L44 4L48 2L52 4L56 2L60 4L64 2L68 4L72 2L76 4L80 2L84 4L88 2L92 4L96 2L100 4",
    );
  });

  it("uses at least two steps and an amplitude of 1 for tiny quads", () => {
    expect(squigglyPath(makeQuad(0, 0, 1, 1))).toBe("M0 0.08L0.5 1.08L1 0.08");
  });

  it("does not produce NaN for a zero-height quad", () => {
    const path = squigglyPath(makeQuad(0, 5, 10, 5));

    expect(path).not.toContain("NaN");
    expect(path.startsWith("M0 5")).toBe(true);
  });
});

describe("smoothPath", () => {
  it("returns an empty path for no points", () => {
    expect(smoothPath([])).toBe("");
  });

  it("draws a tiny line for a single point so round caps show a dot", () => {
    expect(smoothPath([{ x: 1, y: 2 }])).toBe("M1 2l0.01 0");
  });

  it("draws a straight line for two points", () => {
    expect(
      smoothPath([
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ]),
    ).toBe("M0 0L10 5");
  });

  it("uses quadratic curves through midpoints for three or more points", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ];

    expect(smoothPath(points)).toBe("M0 0Q10 0 10 5Q10 10 15 10L20 10");
  });
});

describe("lineEndingPath", () => {
  const tip = { x: 10, y: 0 };
  const from = { x: 0, y: 0 };

  it("returns an empty open path for None", () => {
    expect(lineEndingPath("None", tip, from, 1)).toEqual({ d: "", closed: false });
  });

  it("draws an open arrow pointing away from the line", () => {
    expect(lineEndingPath("OpenArrow", tip, from, 2)).toEqual({
      d: "M4 3L10 0L4 -3",
      closed: false,
    });
  });

  it("draws a closed arrow", () => {
    expect(lineEndingPath("ClosedArrow", tip, from, 2)).toEqual({
      d: "M4 3L10 0L4 -3Z",
      closed: true,
    });
  });

  it("draws reversed arrows pointing back along the line", () => {
    expect(lineEndingPath("ROpenArrow", tip, from, 2)).toEqual({
      d: "M16 3L10 0L16 -3",
      closed: false,
    });
    expect(lineEndingPath("RClosedArrow", tip, from, 2)).toEqual({
      d: "M16 3L10 0L16 -3Z",
      closed: true,
    });
  });

  it("draws a square centred on the tip", () => {
    expect(lineEndingPath("Square", tip, from, 2)).toEqual({
      d: "M7 -3L13 -3L13 3L7 3Z",
      closed: true,
    });
  });

  it("draws a diamond centred on the tip", () => {
    expect(lineEndingPath("Diamond", tip, from, 2)).toEqual({
      d: "M7 0L10 3L13 0L10 -3Z",
      closed: true,
    });
  });

  it("draws a circle of the ending size around the tip", () => {
    expect(lineEndingPath("Circle", tip, from, 2)).toEqual({
      d: "M7 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z",
      closed: true,
    });
  });

  it("draws a butt across the tip", () => {
    expect(lineEndingPath("Butt", tip, from, 2)).toEqual({ d: "M10 3L10 -3", closed: false });
  });

  it("draws a slash across the tip", () => {
    expect(lineEndingPath("Slash", tip, from, 2)).toEqual({
      d: "M8.5 -3L11.5 3",
      closed: false,
    });
  });

  it("uses a minimum size of 6 for thin lines", () => {
    expect(lineEndingPath("Butt", tip, from, 0).d).toBe("M10 3L10 -3");
  });

  it("scales with wide strokes", () => {
    expect(lineEndingPath("Butt", tip, from, 4).d).toBe("M10 6L10 -6");
  });

  it("does not produce NaN when tip and start coincide", () => {
    const styles: LineEnding[] = ["OpenArrow", "Square", "Slash"];

    for (const style of styles) {
      expect(lineEndingPath(style, tip, tip, 1).d).not.toContain("NaN");
    }
  });
});

describe("wrapText", () => {
  const measure = (s: string) => s.length;

  it("keeps text that fits on one line", () => {
    expect(wrapText("hello world", 20, measure)).toEqual(["hello world"]);
  });

  it("breaks at spaces when a line gets too long", () => {
    expect(wrapText("aa bb cc", 5, measure)).toEqual(["aa bb", "cc"]);
  });

  it("keeps hard line breaks", () => {
    expect(wrapText("one\ntwo", 20, measure)).toEqual(["one", "two"]);
  });

  it("returns one empty line for empty text", () => {
    expect(wrapText("", 10, measure)).toEqual([""]);
  });

  it("splits a word that is longer than the line", () => {
    expect(wrapText("abcdefg", 3, measure)).toEqual(["abc", "def", "g"]);
  });

  it("starts a long word on a new line after existing text", () => {
    expect(wrapText("hi abcdef", 4, measure)).toEqual(["hi", "abcd", "ef"]);
  });

  it("puts one character per line when even a single character is too wide", () => {
    expect(wrapText("abc", 0.5, measure)).toEqual(["a", "b", "c"]);
  });
});
