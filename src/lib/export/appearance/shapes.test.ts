// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamText } from "../../../../tests/fixtures/export/inspect";
import { makeAnnotation, makeSquare } from "../../../../tests/fixtures/factories";
import type { PolyAnnotation } from "../../model/types";
import { buildPolyAppearance, buildShapeAppearance } from "./shapes";

describe("buildShapeAppearance", () => {
  it("draws a rectangle inset by half the stroke width", async () => {
    const { ctx } = await makeTestContext();
    const built = buildShapeAppearance(ctx, makeSquare({ strokeWidth: 2 }));
    expect(streamText(ctx.doc, built.stream)).toContain("101 101 98 48 re\nS");
    expect(built.rect).toEqual([100, 100, 200, 150]);
    expect(built.entries.map(([key]) => key)).toEqual(["BS"]);
  });

  it("fills ellipses and writes the interior colour", async () => {
    const { ctx } = await makeTestContext();
    const built = buildShapeAppearance(
      ctx,
      makeSquare({ type: "circle", fillColor: "#00FF00", dash: [2, 2], opacity: 0.3 }),
    );
    const text = streamText(ctx.doc, built.stream);
    expect(text).toContain("0 1 0 rg");
    expect(text).toContain("[2 2] 0 d");
    expect(text.trim().endsWith("B")).toBe(true);
    expect(built.entries.map(([key]) => key)).toEqual(["BS", "IC"]);
  });

  it("fills without stroking when the stroke width is 0", async () => {
    const { ctx } = await makeTestContext();
    const built = buildShapeAppearance(ctx, makeSquare({ strokeWidth: 0, fillColor: "#FFFFFF" }));
    expect(streamText(ctx.doc, built.stream).trim().endsWith("f")).toBe(true);
  });
});

describe("buildPolyAppearance", () => {
  const vertices = [
    { x: 10, y: 10 },
    { x: 50, y: 10 },
    { x: 30, y: 40 },
  ];

  it("closes and fills polygons", async () => {
    const { ctx } = await makeTestContext();
    const polygon = makeAnnotation<PolyAnnotation>({
      type: "polygon",
      rect: [0, 0, 1, 1],
      vertices,
      strokeWidth: 2,
      fillColor: "#FF0000",
      dash: [],
    });
    const built = buildPolyAppearance(ctx, polygon);
    const text = streamText(ctx.doc, built.stream);
    expect(text).toContain("h\nB");
    expect(built.rect).toEqual([0, 0, 52, 42]);
    expect(built.entries[0]).toEqual(["Vertices", expect.anything()]);
    expect(built.entries[0][1].toString()).toBe("[ 10 10 50 10 30 40 ]");
  });

  it("leaves polylines open and unfilled", async () => {
    const { ctx } = await makeTestContext();
    const polyline = makeAnnotation<PolyAnnotation>({
      type: "polyline",
      rect: [0, 0, 1, 1],
      vertices,
      strokeWidth: 1,
      fillColor: "#FF0000",
      dash: [],
    });
    const text = streamText(ctx.doc, buildPolyAppearance(ctx, polyline).stream);
    expect(text).not.toContain("h");
    expect(text.trim().endsWith("S")).toBe(true);
  });

  it("draws nothing without vertices", async () => {
    const { ctx } = await makeTestContext();
    const empty = makeAnnotation<PolyAnnotation>({
      type: "polygon",
      rect: [0, 0, 5, 5],
      vertices: [],
      strokeWidth: 1,
      fillColor: null,
      dash: [],
    });
    const built = buildPolyAppearance(ctx, empty);
    expect(built.rect).toEqual([0, 0, 5, 5]);
    expect(streamText(ctx.doc, built.stream)).not.toContain(" m");
  });
});
