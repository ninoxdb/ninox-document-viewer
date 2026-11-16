import { describe, expect, it } from "vitest";
import { stylesXml, xmlElement } from "../../../tests/fixtures/xlsx/factories";
import {
  DEFAULT_INDEXED_COLORS,
  DEFAULT_THEME_COLORS,
  applyTint,
  parseThemeColors,
  readIndexedColors,
  resolveColor,
  type ColorContext,
} from "./colors";
import { XlsxRenderError } from "./errors";

const context: ColorContext = {
  themeColors: DEFAULT_THEME_COLORS,
  indexedColors: DEFAULT_INDEXED_COLORS,
};

describe("applyTint", () => {
  it("returns the colour unchanged for tint 0", () => {
    expect(applyTint("4472c4", 0)).toBe("4472C4");
  });

  it("lightens towards white and darkens towards black", () => {
    expect(applyTint("4472C4", 0.8)).toBe("DAE3F3");
    // Excel shows 1F3864; it rounds on a 0–240 HLS scale, which can differ by one step.
    expect(applyTint("4472C4", -0.5)).toBe("203864");
    expect(applyTint("000000", 1)).toBe("FFFFFF");
    expect(applyTint("FFFFFF", -1)).toBe("000000");
  });

  it("keeps greys grey and clamps tints outside -1…1", () => {
    expect(applyTint("808080", 0.5)).toBe("C0C0C0");
    expect(applyTint("123456", 5)).toBe("FFFFFF");
  });

  it("handles colours whose largest channel is green or blue", () => {
    expect(applyTint("00FF00", -0.5)).toBe("008000");
    expect(applyTint("0000FF", -0.5)).toBe("000080");
    expect(applyTint("FF00FF", 0.5)).toBe("FF80FF");
  });
});

describe("resolveColor", () => {
  it("reads ARGB and RGB values", () => {
    expect(resolveColor(xmlElement('<color rgb="FF1F4E79"/>'), context)).toBe("#1F4E79");
    expect(resolveColor(xmlElement('<color rgb="1f4e79"/>'), context)).toBe("#1F4E79");
  });

  it("resolves theme colours with tint", () => {
    expect(resolveColor(xmlElement('<color theme="4" tint="0.8"/>'), context)).toBe("#DAE3F3");
    expect(resolveColor(xmlElement('<color theme="1"/>'), context)).toBe("#000000");
  });

  it("resolves indexed colours including the system colours", () => {
    expect(resolveColor(xmlElement('<color indexed="10"/>'), context)).toBe("#FF0000");
    expect(resolveColor(xmlElement('<color indexed="64"/>'), context)).toBe("#000000");
    expect(resolveColor(xmlElement('<color indexed="65"/>'), context)).toBe("#FFFFFF");
  });

  it("returns null for automatic, missing or unresolvable colours", () => {
    expect(resolveColor(xmlElement('<color auto="1"/>'), context)).toBeNull();
    expect(resolveColor(null, context)).toBeNull();
    expect(resolveColor(xmlElement("<color/>"), context)).toBeNull();
    expect(resolveColor(xmlElement('<color rgb="red"/>'), context)).toBeNull();
    expect(resolveColor(xmlElement('<color theme="40"/>'), context)).toBeNull();
    expect(resolveColor(xmlElement('<color indexed="99"/>'), context)).toBeNull();
  });
});

describe("readIndexedColors", () => {
  it("returns the default palette without an override", () => {
    expect(readIndexedColors(xmlElement(stylesXml("")))).toBe(DEFAULT_INDEXED_COLORS);
    expect(readIndexedColors(null)).toBe(DEFAULT_INDEXED_COLORS);
  });

  it("applies a custom palette and keeps defaults for missing or invalid entries", () => {
    const root = xmlElement(
      stylesXml(
        '<colors><indexedColors><rgbColor rgb="FF112233"/><rgbColor rgb="bad"/></indexedColors></colors>',
      ),
    );

    const palette = readIndexedColors(root);

    expect(palette[0]).toBe("112233");
    expect(palette[1]).toBe(DEFAULT_INDEXED_COLORS[1]);
    expect(palette).toHaveLength(64);
  });
});

describe("parseThemeColors", () => {
  it("returns the Office defaults without a theme", () => {
    expect(parseThemeColors(null)).toBe(DEFAULT_THEME_COLORS);
  });

  it("reads the scheme in SpreadsheetML index order", () => {
    const xml =
      '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="t">' +
      '<a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="fefefe"/></a:lt1>' +
      '<a:accent1><a:srgbClr val="AA0000"/></a:accent1></a:clrScheme></a:themeElements></a:theme>';

    const colors = parseThemeColors(xml);

    expect(colors[0]).toBe("FEFEFE");
    expect(colors[1]).toBe("111111");
    expect(colors[4]).toBe("AA0000");
    expect(colors[2]).toBe(DEFAULT_THEME_COLORS[2]);
  });

  it("falls back to the defaults for a theme without a colour scheme", () => {
    expect(parseThemeColors("<theme/>")).toEqual(DEFAULT_THEME_COLORS);
  });

  it("throws corrupt for malformed XML", () => {
    expect(() => parseThemeColors("<theme>")).toThrow(XlsxRenderError);
  });
});
