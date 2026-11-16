// @vitest-environment node
import { PDFDocument } from "@cantoo/pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it, vi } from "vitest";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { FontRegistry } from "./fontRegistry";
import { ExportError, type ExportWarning, type FontProvider } from "./types";

async function registry(provider: FontProvider = nodeFontProvider()) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const warnings: ExportWarning[] = [];
  return { fonts: new FontRegistry(doc, provider, (w) => warnings.push(w)), warnings };
}

describe("FontRegistry.get", () => {
  it("embeds each style once", async () => {
    const provider = nodeFontProvider();
    const load = vi.spyOn(provider, "load");
    const { fonts } = await registry(provider);

    const first = await fonts.get("Helvetica", true, false);
    const second = await fonts.get("Helvetica", true, false);

    expect(second).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    expect(first.codePoints.has("A".codePointAt(0) as number)).toBe(true);
    expect(first.syntheticItalic).toBe(false);
  });

  it("marks mono italics as synthetic", async () => {
    const { fonts } = await registry();
    expect((await fonts.get("Courier", false, true)).syntheticItalic).toBe(true);
  });

  it("wraps provider failures in FONT_LOAD", async () => {
    const { fonts } = await registry({ load: () => Promise.reject(new Error("offline")) });
    await expect(fonts.get("Times", false, false)).rejects.toMatchObject({ code: "FONT_LOAD" });
  });

  it("passes ExportErrors of the provider through", async () => {
    const error = new ExportError("FONT_FORMAT", "bad");
    const { fonts } = await registry({ load: () => Promise.reject(error) });
    await expect(fonts.get("Times", false, false)).rejects.toBe(error);
  });
});

describe("FontRegistry.sanitize", () => {
  it("returns text the font can show unchanged", async () => {
    const { fonts, warnings } = await registry();
    const font = await fonts.get("Helvetica", false, false);
    expect(fonts.sanitize(font, "Grüße €\nzwei")).toBe("Grüße €\nzwei");
    expect(warnings).toEqual([]);
  });

  it("replaces missing glyphs and warns once per character", async () => {
    const { fonts, warnings } = await registry();
    const font = await fonts.get("Helvetica", false, false);

    expect(fonts.sanitize(font, "a中b")).toBe("a?b");
    expect(fonts.sanitize(font, "中")).toBe("?");

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ code: "FONT_MISSING_GLYPHS" });
    expect(warnings[0].message).toContain("中");
  });
});

describe("FontRegistry.checkFieldText", () => {
  it("warns about missing glyphs without changing anything", async () => {
    const { fonts, warnings } = await registry();
    const font = await fonts.get("Helvetica", false, false);
    fonts.checkFieldText(font, "ok");
    fonts.checkFieldText(font, "Ж");
    expect(warnings.map((w) => w.code)).toEqual(["FONT_MISSING_GLYPHS"]);
  });
});
