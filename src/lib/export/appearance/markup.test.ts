// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamDict, streamText } from "../../../../tests/fixtures/export/inspect";
import { makeAnnotation } from "../../../../tests/fixtures/factories";
import type { TextMarkupAnnotation } from "../../model/types";
import { buildMarkupAppearance } from "./markup";

const QUAD = [100, 720, 300, 720, 100, 700, 300, 700];

function markup(type: TextMarkupAnnotation["type"], overrides: Partial<TextMarkupAnnotation> = {}) {
  return makeAnnotation<TextMarkupAnnotation>({
    type,
    rect: [100, 700, 300, 720],
    quadPoints: QUAD,
    ...overrides,
  });
}

describe("buildMarkupAppearance", () => {
  it("fills highlights with multiply blending", async () => {
    const { ctx } = await makeTestContext();
    const built = buildMarkupAppearance(ctx, markup("highlight", { opacity: 0.5 }));
    const text = streamText(ctx.doc, built.stream);
    expect(text).toContain("/GS0 gs");
    expect(text).toContain("100 720 m");
    expect(text.trim().endsWith("f")).toBe(true);
    expect(streamDict(ctx.doc, built.stream).toString()).toContain("/Multiply");
    expect(built.entries[0][0]).toBe("QuadPoints");
    expect(built.rect).toEqual([99, 699, 301, 721]);
  });

  it("outlines highlights for PDF/A-1 instead of hiding the text", async () => {
    const { ctx } = await makeTestContext(1);
    const built = buildMarkupAppearance(ctx, markup("highlight"));
    const text = streamText(ctx.doc, built.stream);
    expect(text).not.toContain("gs");
    expect(text).toContain("RG");
    expect(text.trim().endsWith("S")).toBe(true);
  });

  it("draws underline near the bottom and strike-out through the middle", async () => {
    const { ctx } = await makeTestContext();
    const underline = streamText(ctx.doc, buildMarkupAppearance(ctx, markup("underline")).stream);
    const strike = streamText(ctx.doc, buildMarkupAppearance(ctx, markup("strikeout")).stream);
    expect(underline).toContain("100 701.6 m");
    expect(strike).toContain("100 709 m");
  });

  it("draws squiggly lines as a zigzag", async () => {
    const { ctx } = await makeTestContext();
    const text = streamText(ctx.doc, buildMarkupAppearance(ctx, markup("squiggly")).stream);
    expect(text.split("\n").filter((op) => op.endsWith(" l")).length).toBeGreaterThan(10);
  });

  it("keeps the model rectangle when there are no quads", async () => {
    const { ctx } = await makeTestContext();
    const built = buildMarkupAppearance(ctx, markup("squiggly", { quadPoints: [] }));
    expect(built.rect).toEqual([100, 700, 300, 720]);
  });

  it("handles degenerate quads without a height", async () => {
    const { ctx } = await makeTestContext();
    const flat = [100, 700, 300, 700, 100, 700, 300, 700];
    const text = streamText(
      ctx.doc,
      buildMarkupAppearance(ctx, markup("squiggly", { quadPoints: flat })).stream,
    );
    // Without a height the zigzag falls back to pointing up.
    expect(text).toContain("100 700 m");
    expect(text).toContain("300 701 l");
  });
});
