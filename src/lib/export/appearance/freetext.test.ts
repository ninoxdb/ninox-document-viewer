// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamText } from "../../../../tests/fixtures/export/inspect";
import { makeAnnotation } from "../../../../tests/fixtures/factories";
import type { FreeTextAnnotation } from "../../model/types";
import { buildFreeTextAppearance } from "./freetext";

function freeText(overrides: Partial<FreeTextAnnotation> = {}) {
  return makeAnnotation<FreeTextAnnotation>({
    type: "freetext",
    rect: [100, 100, 300, 160],
    text: "Hello world",
    font: { family: "Helvetica", size: 12, bold: false, italic: false },
    textColor: "#000000",
    align: "left",
    fillColor: null,
    borderWidth: 1,
    ...overrides,
  });
}

function entry(built: Awaited<ReturnType<typeof buildFreeTextAppearance>>, key: string) {
  return built.entries.find(([k]) => k === key)?.[1].toString();
}

describe("buildFreeTextAppearance", () => {
  it("draws border and clipped text and describes the style", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildFreeTextAppearance(ctx, freeText());
    const text = streamText(ctx.doc, built.stream);
    expect(text).toContain("100.5 100.5 199 59 re\nS");
    expect(text).toContain("W n");
    expect(text).toMatch(/1 0 0 1 103 \d+(\.\d+)? Tm/);
    expect(entry(built, "DA")).toBe("(0 0 0 rg /Helv 12 Tf)");
    expect(entry(built, "Q")).toBe("0");
    expect(entry(built, "DS")).toMatch(/^<FEFF/);
    expect(built.entries.some(([key]) => key === "IC")).toBe(false);
  });

  it("fills the box and aligns text to the right or centre", async () => {
    const { ctx } = await makeTestContext();
    const right = await buildFreeTextAppearance(
      ctx,
      freeText({ align: "right", fillColor: "#FFFF00", opacity: 0.5 }),
    );
    const center = await buildFreeTextAppearance(
      ctx,
      freeText({ align: "center", borderWidth: 0, text: "x" }),
    );
    expect(streamText(ctx.doc, right.stream)).toContain("1 1 0 rg");
    expect(streamText(ctx.doc, right.stream)).toContain("/GS0 gs");
    expect(entry(right, "Q")).toBe("2");
    expect(right.entries.some(([key]) => key === "IC")).toBe(true);
    expect(entry(center, "Q")).toBe("1");
    expect(streamText(ctx.doc, center.stream)).not.toContain(" re\nS");
  });

  it("uses the requested family and falls back to 12 pt for invalid sizes", async () => {
    const { ctx } = await makeTestContext();
    const built = await buildFreeTextAppearance(
      ctx,
      freeText({ font: { family: "Courier", size: 0, bold: true, italic: true } }),
    );
    expect(entry(built, "DA")).toBe("(0 0 0 rg /Cour 12 Tf)");
    expect(
      new TextDecoder("utf-16be").decode(
        Buffer.from((entry(built, "DS") as string).slice(5, -1), "hex"),
      ),
    ).toContain("bold italic 12pt Courier");
  });

  it("replaces characters the font cannot show", async () => {
    const { ctx, warnings } = await makeTestContext();
    await buildFreeTextAppearance(ctx, freeText({ text: "日本" }));
    expect(warnings.map((w) => w.code)).toEqual(["FONT_MISSING_GLYPHS"]);
  });
});
