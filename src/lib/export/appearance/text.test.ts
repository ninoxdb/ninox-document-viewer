// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { ContentBuilder } from "../content";
import { drawTextLine, fontMetrics, wrapText } from "./text";

const measure = (s: string) => s.length * 5;

describe("wrapText", () => {
  it("breaks between words when a line gets too wide", () => {
    expect(wrapText("aa bb cc", 25, measure)).toEqual(["aa bb", "cc"]);
  });

  it("keeps explicit line breaks and empty lines", () => {
    expect(wrapText("a\r\n\nb", 100, measure)).toEqual(["a", "", "b"]);
  });

  it("breaks words longer than a line between characters", () => {
    expect(wrapText("abcdefgh", 15, measure)).toEqual(["abc", "def", "gh"]);
    expect(wrapText("ab abcdefgh", 15, measure)).toEqual(["ab", "abc", "def", "gh"]);
  });

  it("treats tabs as spaces", () => {
    expect(wrapText("a\tb", 100, measure)).toEqual(["a b"]);
  });

  it("returns one empty line for empty text", () => {
    expect(wrapText("", 10, measure)).toEqual([""]);
  });
});

describe("fontMetrics", () => {
  it("returns ascent and full height in points", async () => {
    const { ctx } = await makeTestContext();
    const font = await ctx.fonts.get("Helvetica", false, false);
    const { ascent, height } = fontMetrics(font, 10);
    expect(ascent).toBeGreaterThan(9);
    expect(height).toBeGreaterThan(ascent);
  });
});

describe("drawTextLine", () => {
  it("writes the encoded text at the baseline", async () => {
    const { ctx } = await makeTestContext();
    const font = await ctx.fonts.get("Helvetica", false, false);
    const content = new ContentBuilder();
    drawTextLine(content, font, "F0", 12, [1, 0, 0], 10, 20, "Hi");
    const text = content.toString();
    expect(text).toContain("/F0 12 Tf");
    expect(text).toContain("1 0 0 1 10 20 Tm");
    expect(text).toMatch(/<[0-9A-F]+> Tj/);
  });

  it("slants synthetic italics", async () => {
    const { ctx } = await makeTestContext();
    const font = await ctx.fonts.get("Courier", false, true);
    const content = new ContentBuilder();
    drawTextLine(content, font, "F0", 12, [0, 0, 0], 0, 0, "x");
    expect(content.toString()).toContain("1 0 0.21 1 0 0 Tm");
  });

  it("writes nothing for empty text", async () => {
    const { ctx } = await makeTestContext();
    const font = await ctx.fonts.get("Helvetica", false, false);
    const content = new ContentBuilder();
    drawTextLine(content, font, "F0", 12, [0, 0, 0], 0, 0, "");
    expect(content.isEmpty()).toBe(true);
  });
});
