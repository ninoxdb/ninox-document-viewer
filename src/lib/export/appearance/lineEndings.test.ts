import { describe, expect, it } from "vitest";
import type { LineEnding } from "../../model/types";
import { ContentBuilder } from "../content";
import { drawLineEnding, endingSize } from "./lineEndings";

const RIGHT = { x: 1, y: 0 };
const TIP = { x: 100, y: 50 };

function draw(ending: LineEnding, filled = false) {
  const content = new ContentBuilder();
  const points = drawLineEnding(content, ending, TIP, RIGHT, 10, { filled });
  return { points, ops: content.toString().split("\n") };
}

describe("endingSize", () => {
  it("scales with the stroke width with a minimum", () => {
    expect(endingSize(1)).toBe(5);
    expect(endingSize(4)).toBe(12);
  });
});

describe("drawLineEnding", () => {
  it("draws nothing for None", () => {
    expect(draw("None")).toEqual({ points: [], ops: [""] });
  });

  it("draws open arrows pointing outwards and closed arrows as triangles", () => {
    const open = draw("OpenArrow");
    expect(open.points[1]).toEqual(TIP);
    expect(open.points[0].x).toBeLessThan(TIP.x);
    expect(open.ops.at(-1)).toBe("S");
    const closed = draw("ClosedArrow", true);
    expect(closed.ops).toContain("h");
    expect(closed.ops.at(-1)).toBe("B");
  });

  it("draws reverse arrows pointing back along the line", () => {
    const open = draw("ROpenArrow");
    expect(open.points[0].x).toBeGreaterThan(TIP.x);
    expect(draw("RClosedArrow").ops.at(-1)).toBe("S");
    expect(draw("RClosedArrow", true).ops.at(-1)).toBe("B");
  });

  it("draws squares, circles and diamonds around the tip", () => {
    expect(draw("Square").points).toHaveLength(4);
    expect(draw("Square", true).ops.at(-1)).toBe("B");
    expect(draw("Circle").ops.filter((op) => op.endsWith(" c"))).toHaveLength(4);
    expect(draw("Circle").points).toHaveLength(4);
    expect(draw("Diamond").points).toContainEqual({ x: 105, y: 50 });
  });

  it("draws butt and slash strokes", () => {
    expect(draw("Butt").points).toEqual([
      { x: 100, y: 55 },
      { x: 100, y: 45 },
    ]);
    const slash = draw("Slash").points;
    expect(slash[0].x).toBeGreaterThan(100);
    expect(slash[1].x).toBeLessThan(100);
  });
});
