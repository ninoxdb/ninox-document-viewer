import { describe, expect, it } from "vitest";
import { stylesXml } from "../../../tests/fixtures/xlsx/factories";
import { DEFAULT_THEME_COLORS } from "./colors";
import { XlsxRenderError } from "./errors";
import { DEFAULT_CELL_STYLE, parseStyles } from "./styles";

const FONTS =
  '<fonts><font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><i val="1"/><u/><strike/><sz val="14"/><color rgb="FF112233"/><name val="Arial"/></font>' +
  '<font><b val="0"/><u val="double"/><name val="Cambria"/></font>' +
  '<font><u val="none"/></font></fonts>';
const FILLS =
  '<fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor theme="4"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><bgColor rgb="FFABCDEF"/></patternFill></fill></fills>';
const BORDERS =
  "<borders><border/>" +
  '<border><left style="thin"><color indexed="10"/></left><right style="medium"/><top style="double"/><bottom style="bogus"/></border>' +
  '<border><start style="dashed"/><end style="dotted"/></border></borders>';

function parse(cellXfs: string, extra = "") {
  return parseStyles(
    stylesXml(`${extra}${FONTS}${FILLS}${BORDERS}<cellXfs>${cellXfs}</cellXfs>`),
    DEFAULT_THEME_COLORS,
    "en-US",
  ).cellStyles;
}

describe("parseStyles", () => {
  it("returns the default style without a styles part", () => {
    expect(parseStyles(null, DEFAULT_THEME_COLORS, "en-US").cellStyles).toEqual([
      DEFAULT_CELL_STYLE,
    ]);
  });

  it("returns the default style when there are no cell formats", () => {
    expect(parseStyles(stylesXml(""), DEFAULT_THEME_COLORS, "en-US").cellStyles).toEqual([
      DEFAULT_CELL_STYLE,
    ]);
  });

  it("resolves fonts", () => {
    const [plain, rich, cambria, noUnderline] = parse(
      '<xf/><xf fontId="1"/><xf fontId="2"/><xf fontId="3"/>',
    );

    expect(plain.font).toMatchObject({ family: "Calibri", sizePt: 11, bold: false, color: null });
    expect(rich.font).toEqual({
      family: "Arial",
      sizePt: 14,
      bold: true,
      italic: true,
      underline: "single",
      strike: true,
      color: "#112233",
    });
    expect(cambria.font).toMatchObject({ family: "Cambria", bold: false, underline: "double" });
    expect(noUnderline.font).toMatchObject({ family: "Calibri", sizePt: 11, underline: "none" });
  });

  it("falls back to the first font for an unknown font id", () => {
    expect(parse('<xf fontId="99"/>')[0].font.family).toBe("Calibri");
  });

  it("resolves solid fills only", () => {
    const fills = parse(
      '<xf fillId="0"/><xf fillId="1"/><xf fillId="2"/><xf fillId="3"/><xf fillId="9"/>',
    ).map((s) => s.fill);

    expect(fills).toEqual([null, null, "#4472C4", "#ABCDEF", null]);
  });

  it("resolves borders, including start/end and unknown styles", () => {
    const [none, mixed, logical] = parse('<xf/><xf borderId="1"/><xf borderId="2"/>');

    expect(none.border).toEqual({ left: null, right: null, top: null, bottom: null });
    expect(mixed.border).toEqual({
      left: { style: "thin", color: "#FF0000" },
      right: { style: "medium", color: null },
      top: { style: "double", color: null },
      bottom: null,
    });
    expect(logical.border.left?.style).toBe("dashed");
    expect(logical.border.right?.style).toBe("dotted");
    expect(parse('<xf borderId="7"/>')[0].border).toEqual(DEFAULT_CELL_STYLE.border);
  });

  it("resolves number formats: custom, built-in and locale-dependent", () => {
    const xml = stylesXml(
      '<numFmts><numFmt numFmtId="164" formatCode="0.0%"/><numFmt formatCode="ignored"/></numFmts>' +
        `${FONTS}<cellXfs><xf numFmtId="164"/><xf numFmtId="4"/><xf numFmtId="14"/><xf/></cellXfs>`,
    );

    const en = parseStyles(xml, DEFAULT_THEME_COLORS, "en-US").cellStyles.map(
      (s) => s.numberFormat,
    );
    const de = parseStyles(xml, DEFAULT_THEME_COLORS, "de-DE").cellStyles.map(
      (s) => s.numberFormat,
    );

    expect(en).toEqual(["0.0%", "#,##0.00", "m/d/yyyy", "General"]);
    expect(de[2]).toBe("dd.mm.yyyy");
  });

  it("reads alignment", () => {
    const styles = parse(
      '<xf/><xf><alignment horizontal="centerContinuous" vertical="center" wrapText="1" indent="2"/></xf>' +
        '<xf><alignment horizontal="right" vertical="top" indent="-1"/></xf>' +
        '<xf><alignment horizontal="distributed" vertical="justify"/></xf>' +
        '<xf><alignment horizontal="weird" vertical="weird"/></xf>',
    );

    expect(styles[0]).toMatchObject({
      horizontal: "general",
      vertical: "bottom",
      wrap: false,
      indent: 0,
    });
    expect(styles[1]).toMatchObject({
      horizontal: "center",
      vertical: "center",
      wrap: true,
      indent: 2,
    });
    expect(styles[2]).toMatchObject({ horizontal: "right", vertical: "top", indent: 0 });
    expect(styles[3]).toMatchObject({ horizontal: "justify", vertical: "top" });
    expect(styles[4]).toMatchObject({ horizontal: "general", vertical: "bottom" });
  });

  it("uses a custom indexed palette", () => {
    const styles = parse(
      '<xf fontId="1"/><xf borderId="1"/>',
      "<colors><indexedColors>" +
        '<rgbColor rgb="FF000000"/>'.repeat(10) +
        '<rgbColor rgb="FF00AA00"/></indexedColors></colors>',
    );

    expect(styles[1].border.left?.color).toBe("#00AA00");
  });

  it("throws corrupt for malformed XML", () => {
    expect(() => parseStyles("<styleSheet>", DEFAULT_THEME_COLORS, "en-US")).toThrow(
      XlsxRenderError,
    );
  });

  it("uses the default font when the workbook declares none", () => {
    expect(
      parseStyles(stylesXml("<cellXfs><xf/></cellXfs>"), DEFAULT_THEME_COLORS, "en-US")
        .cellStyles[0].font,
    ).toEqual(DEFAULT_CELL_STYLE.font);
  });
});
