import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRINT,
  makeWorksheet,
  numberCell,
  textCell,
} from "../../../tests/fixtures/xlsx/factories";
import { XlsxRenderError } from "./errors";
import {
  XLSX_PAGE_CLASS,
  buildWorkbookHtml,
  escapeHtml,
  fontFamilyCss,
  type SheetHtmlInput,
} from "./html";
import { createSheetGrid, layoutSheet } from "./layout";
import { createNumberFormatter, type FormatLocale } from "./numberFormat";
import { DEFAULT_CELL_STYLE, type CellStyle } from "./styles";
import type { Worksheet } from "./worksheet";

const BASE = DEFAULT_CELL_STYLE;

function input(name: string, sheet: Worksheet, styles: CellStyle[]): SheetHtmlInput {
  const grid = createSheetGrid(sheet, styles[0].font);
  return { name, sheet, grid, layout: layoutSheet(sheet, grid, styles, []) };
}

function build(sheet: Worksheet, styles: CellStyle[] = [BASE], locale: FormatLocale = "en-US") {
  return buildWorkbookHtml([input("Data", sheet, styles)], {
    styles,
    formatter: createNumberFormatter(locale, false),
    locale,
  });
}

/** Parses the first page into a DOM for querying. */
function firstPage(sheet: Worksheet, styles: CellStyle[] = [BASE]) {
  const html = build(sheet, styles).pages[0].html;
  const container = document.createElement("div");
  container.innerHTML = html;
  return container.querySelector("section") as HTMLElement;
}

describe("escapeHtml", () => {
  it("escapes markup and quotes", () => {
    expect(escapeHtml(`<b class="x">'&'</b>`)).toBe(
      "&lt;b class=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;",
    );
  });
});

describe("fontFamilyCss", () => {
  it("quotes the family and adds fallbacks", () => {
    expect(fontFamilyCss("Arial")).toBe('"Arial", "Noto Sans", Arial, sans-serif');
  });

  it("adds Carlito for Calibri", () => {
    expect(fontFamilyCss("Calibri")).toContain('"Calibri", Carlito');
  });

  it("strips characters that could break out of the declaration", () => {
    expect(fontFamilyCss('Evil"; } body { color: red')).toBe(
      '"Evil  body  color red", "Noto Sans", Arial, sans-serif',
    );
    expect(fontFamilyCss('";{}')).toBe('Calibri, "Noto Sans", Arial, sans-serif');
  });
});

describe("buildWorkbookHtml: pages", () => {
  it("emits a sized section per page with the page margins", () => {
    const { pages } = build(makeWorksheet({ cells: [numberCell(0, 0, 1)] }));

    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ widthPt: 595.28, heightPt: 841.89 });
    expect(pages[0].html).toContain(`class="${XLSX_PAGE_CLASS}"`);
    expect(pages[0].html).toContain('data-paper="595x842"');
    expect(pages[0].html).toContain("width:595.28pt;min-height:841.89pt;height:841.89pt");
    expect(pages[0].html).toContain("padding:54pt 50.4pt 54pt 50.4pt");
  });

  it("lists each sheet with its first page", () => {
    const styles = [BASE];
    const long = makeWorksheet({
      cells: Array.from({ length: 100 }, (_, r) => numberCell(r, 0, r)),
    });

    const result = buildWorkbookHtml(
      [input("Long", long, styles), input("Empty", makeWorksheet(), styles)],
      { styles, formatter: createNumberFormatter("en-US", false), locale: "en-US" },
    );

    expect(result.sheets).toEqual([
      { name: "Long", firstPage: 0 },
      { name: "Empty", firstPage: 3 },
    ]);
    // 48 rows of 15 pt fit on an A4 page.
    expect(result.pages).toHaveLength(4);
    expect(result.pages[3].html).not.toContain("<table");
  });

  it("labels the table with the sheet name and page number", () => {
    const section = firstPage(makeWorksheet({ cells: [numberCell(0, 0, 1)] }));

    expect(section.querySelector("table")?.getAttribute("aria-label")).toBe("Data – 1/1");
  });

  it("scales and centres the sheet as the page setup asks", () => {
    const cells = Array.from({ length: 20 }, (_, c) => numberCell(0, c, c));
    const section = firstPage(
      makeWorksheet({
        cells,
        print: { ...DEFAULT_PRINT, horizontalCentered: true, verticalCentered: true },
      }),
    );
    const sheet = section.querySelector<HTMLElement>(".nxdv-xlsx-sheet");

    expect(sheet?.style.transform).toBe("scale(0.51)");
    expect(sheet?.style.marginLeft).toBe("2.44pt");
    expect(sheet?.style.marginTop).toBe("363.12pt");
  });

  it("marks gridlines for screen and for print", () => {
    const shown = firstPage(makeWorksheet({ cells: [numberCell(0, 0, 1)] }));
    const printed = firstPage(
      makeWorksheet({
        cells: [numberCell(0, 0, 1)],
        showGridLines: false,
        print: { ...DEFAULT_PRINT, gridLines: true },
      }),
    );

    expect(shown.querySelector("table")?.className).toBe("nxdv-xlsx-table nxdv-xlsx-view-grid");
    expect(printed.querySelector("table")?.className).toBe("nxdv-xlsx-table nxdv-xlsx-print-grid");
  });

  it("sizes columns and rows", () => {
    const section = firstPage(
      makeWorksheet({
        cells: [numberCell(0, 0, 1), numberCell(1, 1, 2)],
        rows: new Map([[1, { heightPt: 30, hidden: false }]]),
      }),
    );

    expect([...section.querySelectorAll("col")].map((c) => c.style.width)).toEqual([
      "48pt",
      "48pt",
    ]);
    expect(section.querySelectorAll("tr")[1].getAttribute("style")).toBe("height:30pt;--h:30pt");
  });

  it("refuses workbooks with more cells than the limit", () => {
    const styles = [BASE];
    const sheet = makeWorksheet({ cells: [numberCell(0, 0, 1), numberCell(9, 9, 1)] });

    expect(() =>
      buildWorkbookHtml([input("Big", sheet, styles)], {
        styles,
        formatter: createNumberFormatter("en-US", false),
        locale: "en-US",
        maxCells: 99,
      }),
    ).toThrow(XlsxRenderError);
  });
});

describe("buildWorkbookHtml: cells", () => {
  it("formats values by type and aligns them like Excel's General alignment", () => {
    const styles: CellStyle[] = [BASE, { ...BASE, numberFormat: "0.00%" }];
    const section = firstPage(
      makeWorksheet({
        cells: [
          numberCell(0, 0, 0.125, 1),
          { row: 0, col: 1, value: { kind: "boolean", value: true }, styleIndex: 0 },
          { row: 0, col: 2, value: { kind: "error", value: "#REF!" }, styleIndex: 0 },
          textCell(0, 3, "x"),
          { row: 0, col: 4, value: { kind: "boolean", value: false }, styleIndex: 0 },
        ],
      }),
      styles,
    );
    const cells = [...section.querySelectorAll("td")];

    expect(cells.map((td) => td.textContent)).toEqual(["12.50%", "TRUE", "#REF!", "x", "FALSE"]);
    expect(cells.map((td) => td.className)).toEqual(["x1 ar", "x0 ac", "x0 ac", "x0", "x0 ac"]);
  });

  it("writes TRUE and FALSE in the reader's language", () => {
    const sheet = makeWorksheet({
      cells: [{ row: 0, col: 0, value: { kind: "boolean", value: true }, styleIndex: 0 }],
    });

    expect(build(sheet, [BASE], "de-DE").pages[0].html).toContain(">WAHR<");
  });

  it.each([
    ["en-GB", "TRUE", "FALSE"],
    ["es-ES", "VERDADERO", "FALSO"],
    ["it-IT", "VERO", "FALSO"],
    ["fr-FR", "VRAI", "FAUX"],
  ] as const)("writes TRUE and FALSE in %s", (locale, yes, no) => {
    const sheet = makeWorksheet({
      cells: [
        { row: 0, col: 0, value: { kind: "boolean", value: true }, styleIndex: 0 },
        { row: 0, col: 1, value: { kind: "boolean", value: false }, styleIndex: 0 },
      ],
    });

    const html = build(sheet, [BASE], locale).pages[0].html;

    expect(html).toContain(`>${yes}<`);
    expect(html).toContain(`>${no}<`);
  });

  it("does not add General alignment classes when the style aligns explicitly", () => {
    const styles: CellStyle[] = [BASE, { ...BASE, horizontal: "center" }];
    const section = firstPage(
      makeWorksheet({
        cells: [
          numberCell(0, 0, 1, 1),
          { row: 0, col: 1, value: { kind: "error", value: "#N/A" }, styleIndex: 1 },
          { row: 0, col: 2, value: { kind: "boolean", value: true }, styleIndex: 1 },
        ],
      }),
      styles,
    );

    expect([...section.querySelectorAll("td")].map((td) => td.className)).toEqual([
      "x1",
      "x1",
      "x1",
    ]);
  });

  it("colours numbers from the format and escapes text", () => {
    const styles: CellStyle[] = [BASE, { ...BASE, numberFormat: "0;[Red]-0" }];
    const section = firstPage(
      makeWorksheet({
        cells: [numberCell(0, 0, -5, 1), textCell(0, 1, "<script>alert(1)</script>")],
      }),
      styles,
    );

    expect(section.querySelector("div[style*='color']")?.getAttribute("style")).toBe(
      "color:#FF0000",
    );
    expect(section.querySelector("script")).toBeNull();
    expect(section.textContent).toContain("<script>alert(1)</script>");
  });

  it("keeps line breaks only in wrapped cells", () => {
    const styles: CellStyle[] = [BASE, { ...BASE, wrap: true }];
    const section = firstPage(
      makeWorksheet({ cells: [textCell(0, 0, "a\nb"), textCell(0, 1, "c\r\nd", 1)] }),
      styles,
    );

    expect([...section.querySelectorAll("td")].map((td) => td.textContent)).toEqual([
      "a b",
      "c\nd",
    ]);
  });

  it("lets left-aligned text spill into empty neighbours up to the next value", () => {
    const styles: CellStyle[] = [BASE, { ...BASE, horizontal: "right" }, { ...BASE, wrap: true }];
    const section = firstPage(
      makeWorksheet({
        cells: [
          textCell(0, 0, "spills over two empty cells"),
          numberCell(0, 3, 1),
          textCell(1, 0, "right aligned", 1),
          textCell(2, 0, "wrapped", 2),
          textCell(3, 0, "next to a value"),
          numberCell(3, 1, 1),
          textCell(4, 0, "before a merge"),
          textCell(5, 3, "last column"),
        ],
        merges: [{ top: 4, left: 1, bottom: 4, right: 2 }],
      }),
      styles,
    );
    const rows = [...section.querySelectorAll("tr")];
    const first = (row: number) => rows[row].querySelector("td") as HTMLElement;

    expect(first(0).className).toBe("x0 o");
    expect(first(0).querySelector("div")?.getAttribute("style")).toBe("width:144pt");
    expect(first(1).className).toBe("x1");
    expect(first(2).className).toBe("x2");
    expect(first(3).className).toBe("x0");
    expect(first(4).className).toBe("x0");
    expect(rows[5].querySelectorAll("td")[3].className).toBe("x0");
  });

  it("merges cells with the top-left content and the outer right and bottom borders", () => {
    const edge = { style: "thin" as const, color: "#00FF00" };
    const styles: CellStyle[] = [
      BASE,
      { ...BASE, fill: "#FFFF00" },
      { ...BASE, border: { ...BASE.border, right: edge } },
      { ...BASE, border: { ...BASE.border, bottom: edge } },
    ];
    const result = build(
      makeWorksheet({
        cells: [
          textCell(0, 0, "Merged", 1),
          { row: 0, col: 2, value: null, styleIndex: 2 },
          { row: 1, col: 0, value: null, styleIndex: 3 },
          numberCell(3, 3, 1),
        ],
        merges: [{ top: 0, left: 0, bottom: 1, right: 2 }],
      }),
      styles,
    );
    const container = document.createElement("div");
    container.innerHTML = result.pages[0].html;
    const merged = container.querySelector("td") as HTMLElement;

    expect(merged.getAttribute("colspan")).toBe("3");
    expect(merged.getAttribute("rowspan")).toBe("2");
    expect(merged.className).toBe("x1 r2 b3");
    expect(merged.querySelector("div")?.getAttribute("style")).toBe("--h:30pt");
    expect(container.querySelectorAll("tr")[0].querySelectorAll("td")).toHaveLength(2);
    expect(container.querySelectorAll("tr")[1].querySelectorAll("td")).toHaveLength(1);
    expect(result.css).toContain(".nxdv-xlsx-page .r2{border-right:0.75pt solid #00FF00}");
    expect(result.css).toContain(".nxdv-xlsx-page .b3{border-bottom:0.75pt solid #00FF00}");
  });

  it("shows a merge that crosses a page break once, on the page with its first cell", () => {
    const cells = Array.from({ length: 60 }, (_, r) => numberCell(r, 1, r));
    const sheet = makeWorksheet({
      cells: [...cells, textCell(40, 0, "Across")],
      merges: [{ top: 40, left: 0, bottom: 55, right: 0 }],
      print: { ...DEFAULT_PRINT, hasPageSetup: true },
    });

    const { pages } = build(sheet);

    expect(pages).toHaveLength(2);
    expect(pages[0].html).toContain("Across");
    expect(pages[1].html).not.toContain("Across");
    expect(pages[1].html).toMatch(/<td class="x0" rowspan="8"><\/td>/);
  });

  it("anchors a merge whose first row is hidden on its first visible row", () => {
    const sheet = makeWorksheet({
      cells: [textCell(0, 0, "Hidden start"), numberCell(3, 1, 1)],
      rows: new Map([[0, { heightPt: null, hidden: true }]]),
      merges: [{ top: 0, left: 0, bottom: 2, right: 0 }],
    });

    const section = firstPage(sheet);

    expect(section.querySelector("td")?.getAttribute("rowspan")).toBe("2");
    expect(section.textContent).toContain("Hidden start");
  });

  it("falls back to the default style for unknown style indexes", () => {
    const section = firstPage(makeWorksheet({ cells: [numberCell(0, 0, 1, 42)] }));

    expect(section.querySelector("td")?.className).toBe("x0 ar");
  });
});

describe("buildWorkbookHtml: stylesheet", () => {
  it("emits only the used styles, with what differs from the default font", () => {
    const styles: CellStyle[] = [
      BASE,
      {
        ...BASE,
        font: {
          ...BASE.font,
          family: "Arial",
          sizePt: 14,
          bold: true,
          italic: true,
          underline: "double",
          strike: true,
          color: "#123456",
        },
        fill: "#ABCDEF",
        horizontal: "right",
        vertical: "center",
        wrap: true,
        indent: 2,
      },
      { ...BASE, font: { ...BASE.font, underline: "single" }, vertical: "top", indent: 1 },
      { ...BASE, fill: "#000000" },
    ];

    const { css } = build(
      makeWorksheet({ cells: [numberCell(0, 0, 1, 1), numberCell(0, 1, 1, 2)] }),
      styles,
    );

    expect(css).toContain(
      '.nxdv-xlsx-page .x1{font-family:"Arial", "Noto Sans", Arial, sans-serif;font-size:14pt;font-weight:700;font-style:italic;text-decoration:underline line-through double;color:#123456;background-color:#ABCDEF;text-align:right;vertical-align:middle;white-space:pre-wrap;overflow-wrap:break-word;padding-right:16.5pt}',
    );
    expect(css).toContain(
      ".nxdv-xlsx-page .x2{text-decoration:underline;vertical-align:top;padding-left:9pt}",
    );
    expect(css).not.toContain(".x3");
    expect(css).not.toContain(".x0{");
  });

  it("styles the table with the default font and has base rules", () => {
    const { css } = build(makeWorksheet({ cells: [numberCell(0, 0, 1)] }));

    expect(css).toContain("table{border-collapse:collapse;table-layout:fixed;font-family:");
    expect(css).toContain(
      ":where(.nxdv-xlsx-page .nxdv-xlsx-print-grid) td{border:0.5pt solid #bfbfbf}",
    );
  });

  it("maps every border style", () => {
    const styles: CellStyle[] = [
      BASE,
      ...(
        [
          "hair",
          "medium",
          "thick",
          "dashed",
          "dotted",
          "double",
          "mediumDashed",
          "dashDot",
          "mediumDashDot",
          "dashDotDot",
          "mediumDashDotDot",
          "slantDashDot",
        ] as const
      ).map((style): CellStyle => ({
        ...BASE,
        border: { left: { style, color: null }, right: null, top: null, bottom: null },
      })),
    ];
    const cells = styles.map((_, i) => numberCell(0, i, 1, i));

    const { css } = build(makeWorksheet({ cells }), styles);

    expect(css).toContain("x1{border-left:0.5pt dotted #000}");
    expect(css).toContain("x3{border-left:2.25pt solid #000}");
    expect(css).toContain("x6{border-left:2.25pt double #000}");
    expect(css).toContain("x12{border-left:1.5pt dashed #000}");
  });

  it("keeps the stylesheet free of injected rules from a font name", () => {
    const styles: CellStyle[] = [
      BASE,
      { ...BASE, font: { ...BASE.font, family: "x}body{display:none" } },
    ];

    const { css } = build(makeWorksheet({ cells: [numberCell(0, 0, 1, 1)] }), styles);

    expect(css).not.toContain("body{");
  });
});
