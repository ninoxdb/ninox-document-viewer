// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamText } from "../../../../tests/fixtures/export/inspect";
import { makeAnnotation } from "../../../../tests/fixtures/factories";
import type { LineAnnotation } from "../../model/types";
import { buildLineAppearance } from "./line";

function line(overrides: Partial<LineAnnotation> = {}) {
  return makeAnnotation<LineAnnotation>({
    type: "line",
    rect: [50, 50, 150, 50],
    start: { x: 50, y: 50 },
    end: { x: 150, y: 50 },
    strokeWidth: 2,
    lineStart: "None",
    lineEnd: "ClosedArrow",
    dash: [],
    fillColor: null,
    ...overrides,
  });
}

describe("buildLineAppearance", () => {
  it("writes /L, /LE and /BS and grows the rectangle around the arrow head", async () => {
    const { ctx } = await makeTestContext();
    const built = buildLineAppearance(ctx, line());
    expect(built.entries.map(([key]) => key)).toEqual(["L", "LE", "BS"]);
    expect(built.entries[1][1].toString()).toBe("[ /None /ClosedArrow ]");
    expect(built.rect[1]).toBeLessThan(50);
    expect(built.rect[3]).toBeGreaterThan(50);
  });

  it("dashes the line but draws endings solid, filled with the interior colour", async () => {
    const { ctx } = await makeTestContext();
    const built = buildLineAppearance(
      ctx,
      line({ dash: [4, 2], fillColor: "#00FF00", opacity: 0.5 }),
    );
    const text = streamText(ctx.doc, built.stream);
    expect(text).toContain("[4 2] 0 d");
    expect(text).toContain("[] 0 d");
    expect(text).toContain("0 1 0 rg");
    expect(text.trim().endsWith("B")).toBe(true);
    expect(built.entries.map(([key]) => key)).toEqual(["L", "LE", "BS", "IC"]);
  });

  it("handles zero-length lines", async () => {
    const { ctx } = await makeTestContext();
    const built = buildLineAppearance(ctx, line({ end: { x: 50, y: 50 }, lineStart: "OpenArrow" }));
    expect(built.rect[0]).toBeLessThan(50);
  });
});
