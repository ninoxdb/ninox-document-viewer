// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamText } from "../../../../tests/fixtures/export/inspect";
import { makeInk } from "../../../../tests/fixtures/factories";
import { buildInkAppearance } from "./ink";

describe("buildInkAppearance", () => {
  it("strokes every path with round caps and lists the ink", async () => {
    const { ctx } = await makeTestContext();
    const built = buildInkAppearance(ctx, makeInk({ opacity: 0.5 }));
    const text = streamText(ctx.doc, built.stream);
    expect(text).toContain("1 J");
    expect(text).toContain("/GS0 gs");
    expect(text.trim().endsWith("S")).toBe(true);
    expect(built.entries.map(([key]) => key)).toEqual(["InkList", "BS"]);
    expect(built.entries[0][1].toString()).toBe("[ [ 10 10 30 40 60 60 ] ]");
  });

  it("draws single points as dots and grows the rectangle", async () => {
    const { ctx } = await makeTestContext();
    const built = buildInkAppearance(
      ctx,
      makeInk({ rect: [0, 0, 1, 1], strokes: [[{ x: 50, y: 50 }]], strokeWidth: 4 }),
    );
    expect(streamText(ctx.doc, built.stream)).toContain("50 50 m\n50 50 l");
    expect(built.rect).toEqual([0, 0, 53, 53]);
  });

  it("writes nothing to paint for empty strokes", async () => {
    const { ctx } = await makeTestContext();
    const built = buildInkAppearance(ctx, makeInk({ strokes: [[]], strokeWidth: -1 }));
    expect(streamText(ctx.doc, built.stream)).not.toContain("S");
    expect(built.rect).toEqual([10, 10, 60, 60]);
  });
});
