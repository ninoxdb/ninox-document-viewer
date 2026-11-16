import { describe, expect, it } from "vitest";
import { ContentBuilder, pdfNumber } from "./content";

describe("pdfNumber", () => {
  it("rounds to four decimals", () => {
    expect(pdfNumber(1 / 3)).toBe("0.3333");
  });

  it("writes integers without decimals and never -0", () => {
    expect(pdfNumber(12)).toBe("12");
    expect(pdfNumber(-0.00001)).toBe("0");
  });

  it("maps non-finite values to 0", () => {
    expect(pdfNumber(Number.NaN)).toBe("0");
    expect(pdfNumber(Number.POSITIVE_INFINITY)).toBe("0");
  });
});

describe("ContentBuilder", () => {
  it("starts empty", () => {
    const content = new ContentBuilder();
    expect(content.isEmpty()).toBe(true);
    expect(content.toString()).toBe("");
  });

  it("writes state, colour and path operators in order", () => {
    const content = new ContentBuilder()
      .save()
      .transform(1, 0, 0, 1, 10, 20)
      .strokeColor([1, 0, 0])
      .fillColor([0, 0, 1])
      .lineWidth(2)
      .dash([3, 1])
      .roundJoins()
      .graphicsState("GS0")
      .moveTo({ x: 0, y: 0 })
      .lineTo({ x: 5, y: 5 })
      .curveTo({ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 })
      .rect(0, 0, 10, 10)
      .clip()
      .restore();

    expect(content.toString().split("\n")).toEqual([
      "q",
      "1 0 0 1 10 20 cm",
      "1 0 0 RG",
      "0 0 1 rg",
      "2 w",
      "[3 1] 0 d",
      "1 J",
      "1 j",
      "/GS0 gs",
      "0 0 m",
      "5 5 l",
      "1 2 3 4 5 6 c",
      "0 0 10 10 re",
      "W n",
      "Q",
    ]);
  });

  it("adds closed and open polylines and skips empty ones", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
    expect(new ContentBuilder().polyline(points, true).toString()).toBe("0 0 m\n1 1 l\nh");
    expect(new ContentBuilder().polyline(points, false).toString()).toBe("0 0 m\n1 1 l");
    expect(new ContentBuilder().polyline([], true).isEmpty()).toBe(true);
  });

  it("builds an ellipse from four curves", () => {
    const ops = new ContentBuilder().ellipse(0, 0, 10, 20).toString().split("\n");
    expect(ops[0]).toBe("10 10 m");
    expect(ops.filter((op) => op.endsWith(" c"))).toHaveLength(4);
    expect(ops.at(-1)).toBe("h");
  });

  it("clamps the corner radius of rounded rectangles", () => {
    const ops = new ContentBuilder().roundedRect(0, 0, 10, 4, 100).toString().split("\n");
    expect(ops[0]).toBe("2 0 m");
    expect(ops.filter((op) => op.endsWith(" c"))).toHaveLength(4);
  });

  it("chooses the paint operator from fill and stroke", () => {
    const paint = (fill: boolean, stroke: boolean) =>
      new ContentBuilder().paint(fill, stroke).toString();
    expect(paint(true, true)).toBe("B");
    expect(paint(true, false)).toBe("f");
    expect(paint(false, true)).toBe("S");
    expect(paint(false, false)).toBe("n");
  });
});
