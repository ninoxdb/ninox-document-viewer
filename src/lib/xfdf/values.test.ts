import { describe, expect, it } from "vitest";
import {
  boundingRect,
  fontFaceFromName,
  formatDefaultAppearance,
  formatDefaultStyle,
  formatNumber,
  formatPointList,
  hexToRgb,
  normalizeHexColor,
  parseAlign,
  parseDefaultAppearance,
  parseDefaultStyle,
  parseNumberList,
  parsePointList,
  rgbToHex,
  toRect,
} from "./values";

const helvetica = { family: "Helvetica" as const, size: 12, bold: false, italic: false };

describe("normalizeHexColor", () => {
  it("upper-cases a six-digit colour", () => {
    expect(normalizeHexColor("#e44234")).toBe("#E44234");
  });

  it("adds a missing hash and expands three-digit colours", () => {
    expect(normalizeHexColor("fff")).toBe("#FFFFFF");
    expect(normalizeHexColor(" #a1b ")).toBe("#AA11BB");
  });

  it("returns null for missing or invalid input", () => {
    expect(normalizeHexColor(null)).toBeNull();
    expect(normalizeHexColor(undefined)).toBeNull();
    expect(normalizeHexColor("#12345")).toBeNull();
    expect(normalizeHexColor("red")).toBeNull();
  });
});

describe("rgbToHex", () => {
  it("converts 0..1 components", () => {
    expect(rgbToHex([1, 0, 0.5], 1)).toBe("#FF0080");
  });

  it("converts 0..255 components, e.g. a pdf.js Uint8ClampedArray", () => {
    expect(rgbToHex(new Uint8ClampedArray([0, 128, 255]), 255)).toBe("#0080FF");
  });

  it("clamps out-of-range components", () => {
    expect(rgbToHex([2, -1, 0], 1)).toBe("#FF0000");
  });

  it("returns null unless exactly three finite components are given", () => {
    expect(rgbToHex([1, 0], 1)).toBeNull();
    expect(rgbToHex([1, Number.NaN, 0], 1)).toBeNull();
  });
});

describe("hexToRgb", () => {
  it("returns components in 0..1 with at most four decimals", () => {
    expect(hexToRgb("#FF8000")).toEqual([1, 0.502, 0]);
  });

  it("returns black for an invalid colour", () => {
    expect(hexToRgb("nope")).toEqual([0, 0, 0]);
  });
});

describe("parseNumberList", () => {
  it("splits on commas, semicolons and whitespace", () => {
    expect(parseNumberList("1,2;3 4\n-5.5")).toEqual([1, 2, 3, 4, -5.5]);
  });

  it("returns an empty list for missing input or a non-number token", () => {
    expect(parseNumberList(null)).toEqual([]);
    expect(parseNumberList("")).toEqual([]);
    expect(parseNumberList("1,x,3")).toEqual([]);
  });
});

describe("parsePointList", () => {
  it("pairs coordinates into points", () => {
    expect(parsePointList("1,2;3,4")).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ]);
  });

  it("returns an empty list for an odd number of coordinates", () => {
    expect(parsePointList("1,2;3")).toEqual([]);
  });

  it("returns an empty list for missing input", () => {
    expect(parsePointList(undefined)).toEqual([]);
  });
});

describe("toRect", () => {
  it("normalizes corners", () => {
    expect(toRect([10, 20, 0, 5])).toEqual([0, 5, 10, 20]);
  });

  it("returns null for missing input, wrong length or non-finite values", () => {
    expect(toRect(null)).toBeNull();
    expect(toRect([1, 2, 3])).toBeNull();
    expect(toRect([1, 2, 3, Number.POSITIVE_INFINITY])).toBeNull();
  });
});

describe("boundingRect", () => {
  it("returns the bounds of all points", () => {
    expect(
      boundingRect([
        { x: 5, y: 1 },
        { x: -2, y: 9 },
      ]),
    ).toEqual([-2, 1, 5, 9]);
  });

  it("returns null for no points", () => {
    expect(boundingRect([])).toBeNull();
  });
});

describe("formatNumber", () => {
  it("keeps full precision so parsing returns the same number", () => {
    const value = 111.07900000000001;
    expect(Number(formatNumber(value))).toBe(value);
  });

  it("writes negative zero as 0", () => {
    expect(formatNumber(-0)).toBe("0");
  });
});

describe("formatPointList", () => {
  it("writes x,y pairs separated by semicolons", () => {
    expect(
      formatPointList([
        { x: 1, y: 2.5 },
        { x: 3, y: 4 },
      ]),
    ).toBe("1,2.5;3,4");
  });
});

describe("fontFaceFromName", () => {
  it("maps AcroForm aliases of the standard fonts", () => {
    expect(fontFaceFromName("Helv")).toEqual({ family: "Helvetica", bold: false, italic: false });
    expect(fontFaceFromName("TiBI")).toEqual({ family: "Times", bold: true, italic: true });
    expect(fontFaceFromName("CoOb")).toEqual({ family: "Courier", bold: false, italic: true });
  });

  it("detects family and style in full font names", () => {
    expect(fontFaceFromName("Times-BoldItalic")).toEqual({
      family: "Times",
      bold: true,
      italic: true,
    });
    expect(fontFaceFromName("Courier New")).toEqual({
      family: "Courier",
      bold: false,
      italic: false,
    });
    expect(fontFaceFromName("Helvetica-Oblique")).toEqual({
      family: "Helvetica",
      bold: false,
      italic: true,
    });
  });

  it("treats sans-serif names as Helvetica and unknown fonts as regular Helvetica", () => {
    expect(fontFaceFromName("Noto Sans Serif").family).toBe("Helvetica");
    expect(fontFaceFromName("Comic")).toEqual({ family: "Helvetica", bold: false, italic: false });
  });
});

describe("parseDefaultAppearance", () => {
  it("reads font, size and fill colour", () => {
    expect(parseDefaultAppearance("/Helv 12 Tf 1 0 0 rg")).toEqual({
      fontName: "Helv",
      fontSize: 12,
      textColor: "#FF0000",
    });
  });

  it("reads stroke colours and gray and CMYK operators", () => {
    expect(parseDefaultAppearance("0.5 g 0 0 1 RG /Cour 9 Tf")).toEqual({
      textColor: "#808080",
      strokeColor: "#0000FF",
      fontName: "Cour",
      fontSize: 9,
    });
    expect(parseDefaultAppearance("0 1 1 0 k")).toEqual({ textColor: "#FF0000" });
  });

  it("ignores a zero font size and malformed colour operands", () => {
    expect(parseDefaultAppearance("/Helv 0 Tf 1 g 1 0 rg 1 0 K")).toEqual({
      fontName: "Helv",
      textColor: "#FFFFFF",
    });
    expect(parseDefaultAppearance("1 2 g")).toEqual({});
  });

  it("returns an empty object for missing input", () => {
    expect(parseDefaultAppearance(null)).toEqual({});
  });
});

describe("formatDefaultAppearance", () => {
  it("writes the AcroForm font alias, size and fill colour", () => {
    expect(formatDefaultAppearance({ ...helvetica, family: "Times", size: 14 }, "#FF0000")).toBe(
      "/TiRo 14 Tf 1 0 0 rg",
    );
  });
});

describe("parseAlign", () => {
  it("maps CSS and XFDF keywords", () => {
    expect(parseAlign("left")).toBe("left");
    expect(parseAlign("centered")).toBe("center");
    expect(parseAlign(" Right ")).toBe("right");
    expect(parseAlign("end")).toBe("right");
  });

  it("returns undefined for unknown or missing values", () => {
    expect(parseAlign("justify")).toBeUndefined();
    expect(parseAlign(null)).toBeUndefined();
  });
});

describe("parseDefaultStyle", () => {
  it("reads the font shorthand, alignment and colour stored XFDF uses", () => {
    expect(parseDefaultStyle("font: Helvetica 12pt; text-align:left; color:#E44234")).toEqual({
      family: "Helvetica",
      size: 12,
      align: "left",
      color: "#E44234",
    });
  });

  it("reads bold and italic keywords in the shorthand", () => {
    expect(parseDefaultStyle("font: bold italic normal 10.5pt 'Times New Roman',serif")).toEqual({
      family: "Times",
      size: 10.5,
      bold: true,
      italic: true,
    });
  });

  it("reads longhand properties", () => {
    expect(
      parseDefaultStyle(
        "font-family: 'Courier'; font-size: 9px; font-weight: 700; font-style: oblique; text-align: center",
      ),
    ).toEqual({ family: "Courier", size: 9, bold: true, italic: true, align: "center" });
    expect(parseDefaultStyle("font-weight: normal; font-style: normal")).toEqual({
      bold: false,
      italic: false,
    });
  });

  it("skips declarations without a colon and unknown properties", () => {
    expect(parseDefaultStyle("garbage; line-height: 2; color: notacolor")).toEqual({
      color: undefined,
    });
  });

  it("returns an empty object for missing input", () => {
    expect(parseDefaultStyle(undefined)).toEqual({});
  });
});

describe("formatDefaultStyle", () => {
  it("writes font, alignment and colour", () => {
    expect(formatDefaultStyle(helvetica, "left", "#E44234")).toBe(
      "font: Helvetica 12pt; text-align: left; color: #E44234",
    );
  });

  it("adds weight and style for bold italic fonts", () => {
    expect(formatDefaultStyle({ ...helvetica, bold: true, italic: true }, "right", "#000000")).toBe(
      "font: Helvetica 12pt; font-weight: bold; font-style: italic; text-align: right; color: #000000",
    );
  });
});
