import { describe, expect, it } from "vitest";
import { DEFAULT_PRINT, makeWorksheet, numberCell } from "../../../tests/fixtures/xlsx/factories";
import { A4_PAGE_SIZE } from "../docx/pageGeometry";
import { MAX_COLUMN, MAX_ROW } from "./cellRef";
import {
  DEFAULT_MARGINS,
  columnWidthPx,
  createSheetGrid,
  layoutSheet,
  maxDigitWidthPx,
  pageSizeFor,
  usedRange,
  type SheetGrid,
} from "./layout";
import { DEFAULT_CELL_STYLE, type CellStyle } from "./styles";
import type { Worksheet } from "./worksheet";

const FONT = DEFAULT_CELL_STYLE.font;
const FILLED: CellStyle = { ...DEFAULT_CELL_STYLE, fill: "#FF0000" };
const BORDERED: CellStyle = {
  ...DEFAULT_CELL_STYLE,
  border: { ...DEFAULT_CELL_STYLE.border, bottom: { style: "thin", color: null } },
};
const STYLES = [DEFAULT_CELL_STYLE, FILLED, BORDERED];

/** A sheet with a number in every cell of a rows × cols block. */
function block(rows: number, cols: number, overrides: Partial<Worksheet> = {}): Worksheet {
  const cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push(numberCell(r, c, 1));
  return makeWorksheet({ cells, ...overrides });
}

function layout(sheet: Worksheet, areas = [] as Parameters<typeof layoutSheet>[3]) {
  return layoutSheet(sheet, createSheetGrid(sheet, FONT), STYLES, areas);
}

const span = (indexes: number[]) => [indexes[0], indexes[indexes.length - 1]];

describe("pageSizeFor", () => {
  it("defaults to A4 portrait", () => {
    expect(pageSizeFor(DEFAULT_PRINT)).toEqual(A4_PAGE_SIZE);
    expect(pageSizeFor({ ...DEFAULT_PRINT, paperSize: 99 })).toEqual(A4_PAGE_SIZE);
  });

  it("maps paper codes and swaps for landscape", () => {
    expect(pageSizeFor({ ...DEFAULT_PRINT, paperSize: 1 })).toEqual({
      widthPt: 612,
      heightPt: 792,
    });
    expect(pageSizeFor({ ...DEFAULT_PRINT, paperSize: 1, orientation: "landscape" })).toEqual({
      widthPt: 792,
      heightPt: 612,
    });
  });
});

describe("maxDigitWidthPx", () => {
  it("is 7 px for 11 pt and scales with the size", () => {
    expect(maxDigitWidthPx(FONT)).toBe(7);
    expect(maxDigitWidthPx({ ...FONT, sizePt: 22 })).toBe(14);
  });

  it("is at least 1 px", () => {
    expect(maxDigitWidthPx({ ...FONT, sizePt: 0.1 })).toBe(1);
  });
});

describe("columnWidthPx", () => {
  it("converts Excel widths like Excel", () => {
    expect(columnWidthPx(9.140625, 7)).toBe(64);
    expect(columnWidthPx(20, 7)).toBe(140);
    expect(columnWidthPx(0, 7)).toBe(0);
  });
});

describe("createSheetGrid", () => {
  it("uses 64 px default columns and the default row height", () => {
    const grid = createSheetGrid(makeWorksheet(), FONT);

    expect(grid.columnWidthPt(5)).toBe(48);
    expect(grid.rowHeightPt(5)).toBe(15);
  });

  it("applies column widths, hidden columns and a default column width", () => {
    const sheet = makeWorksheet({
      defaultColumnWidth: 10,
      columns: [
        { first: 0, last: 1, width: 20, hidden: false },
        { first: 2, last: 2, width: 20, hidden: true },
        { first: 3, last: 3, width: null, hidden: false },
      ],
    });

    const grid = createSheetGrid(sheet, FONT);

    expect(grid.columnWidthPt(1)).toBe(105);
    expect(grid.columnWidthPt(1)).toBe(105);
    expect(grid.columnWidthPt(2)).toBe(0);
    expect(grid.columnWidthPt(3)).toBe(52.5);
  });

  it("scales the default width with baseColWidth", () => {
    expect(createSheetGrid(makeWorksheet({ baseColumnWidth: 16 }), FONT).columnWidthPt(0)).toBe(96);
  });

  it("applies row heights and hidden rows", () => {
    const sheet = makeWorksheet({
      rows: new Map([
        [0, { heightPt: 30, hidden: false }],
        [1, { heightPt: 30, hidden: true }],
        [2, { heightPt: null, hidden: false }],
      ]),
    });

    const grid = createSheetGrid(sheet, FONT);

    expect([0, 1, 2].map((r) => grid.rowHeightPt(r))).toEqual([30, 0, 15]);
  });
});

describe("usedRange", () => {
  it("is null for an empty sheet", () => {
    expect(usedRange(makeWorksheet(), STYLES)).toBeNull();
  });

  it("covers values, filled and bordered cells and merges, not plain styled cells", () => {
    const sheet = makeWorksheet({
      cells: [
        numberCell(2, 2, 1),
        { row: 0, col: 4, value: null, styleIndex: 1 },
        { row: 6, col: 1, value: null, styleIndex: 2 },
        { row: 50, col: 50, value: null, styleIndex: 0 },
        { row: 60, col: 60, value: null, styleIndex: 99 },
      ],
      merges: [{ top: 1, left: 0, bottom: 3, right: 1 }],
    });

    expect(usedRange(sheet, STYLES)).toEqual({ top: 0, left: 0, bottom: 6, right: 4 });
  });
});

describe("layoutSheet", () => {
  it("gives an empty sheet one empty page", () => {
    expect(layout(makeWorksheet())).toEqual({
      pageSize: A4_PAGE_SIZE,
      margins: DEFAULT_MARGINS,
      scale: 1,
      pages: [{ rows: [], cols: [] }],
    });
  });

  it("fits all columns to the page width without a page setup", () => {
    // 20 × 48 pt columns on 494.48 pt of A4 width → 51 %.
    const result = layout(block(100, 20));

    expect(result.scale).toBe(0.51);
    expect(result.pages.map((p) => [span(p.rows), span(p.cols)])).toEqual([
      [
        [0, 94],
        [0, 19],
      ],
      [
        [95, 99],
        [0, 19],
      ],
    ]);
  });

  it("never enlarges when fitting", () => {
    expect(layout(block(2, 2)).scale).toBe(1);
  });

  it("splits rows and columns at 100 % and orders pages down, then over", () => {
    const sheet = block(60, 12, { print: { ...DEFAULT_PRINT, hasPageSetup: true } });

    const result = layout(sheet);

    expect(result.scale).toBe(1);
    expect(result.pages.map((p) => [span(p.rows), span(p.cols)])).toEqual([
      [
        [0, 47],
        [0, 9],
      ],
      [
        [48, 59],
        [0, 9],
      ],
      [
        [0, 47],
        [10, 11],
      ],
      [
        [48, 59],
        [10, 11],
      ],
    ]);
  });

  it("orders pages over, then down when asked", () => {
    const sheet = block(60, 12, {
      print: { ...DEFAULT_PRINT, hasPageSetup: true, pageOrder: "overThenDown" },
    });

    expect(layout(sheet).pages.map((p) => [p.rows[0], p.cols[0]])).toEqual([
      [0, 0],
      [0, 10],
      [48, 0],
      [48, 10],
    ]);
  });

  it("starts new pages at manual breaks", () => {
    const sheet = block(30, 2, {
      print: { ...DEFAULT_PRINT, hasPageSetup: true, rowBreaks: [10], colBreaks: [1] },
    });

    expect(layout(sheet).pages.map((p) => [span(p.rows), span(p.cols)])).toEqual([
      [
        [0, 9],
        [0, 0],
      ],
      [
        [10, 29],
        [0, 0],
      ],
      [
        [0, 9],
        [1, 1],
      ],
      [
        [10, 29],
        [1, 1],
      ],
    ]);
  });

  it("fits to one page tall and ignores manual breaks when fitting", () => {
    // 60 rows × 15 pt on 733.89 pt of height → 81 %.
    const sheet = block(60, 2, {
      print: {
        ...DEFAULT_PRINT,
        hasPageSetup: true,
        fitToPage: true,
        fitToWidth: 0,
        fitToHeight: 1,
        rowBreaks: [10],
      },
    });

    const result = layout(sheet);

    expect(result.scale).toBe(0.81);
    expect(result.pages).toHaveLength(1);
  });

  it("stops shrinking at 10 %", () => {
    const sheet = block(1, 200, {
      print: { ...DEFAULT_PRINT, hasPageSetup: true, fitToPage: true, fitToHeight: 0 },
    });

    expect(layout(sheet).scale).toBe(0.1);
  });

  it("clamps the print scale to 10–400 %", () => {
    const setup = { ...DEFAULT_PRINT, hasPageSetup: true };

    expect(layout(block(1, 1, { print: { ...setup, scale: 1000 } })).scale).toBe(4);
    expect(layout(block(1, 1, { print: { ...setup, scale: 1 } })).scale).toBe(0.1);
  });

  it("uses the sheet's paper size and margins", () => {
    const margins = { left: 10, right: 10, top: 10, bottom: 10 };
    const sheet = block(1, 1, {
      print: { ...DEFAULT_PRINT, hasPageSetup: true, orientation: "landscape", margins },
    });

    const result = layout(sheet);

    expect(result.pageSize).toEqual({
      widthPt: A4_PAGE_SIZE.heightPt,
      heightPt: A4_PAGE_SIZE.widthPt,
    });
    expect(result.margins).toBe(margins);
  });

  it("prints only the print areas, clamping whole columns and rows to the used range", () => {
    const sheet = block(10, 10, { print: { ...DEFAULT_PRINT, hasPageSetup: true } });

    const result = layout(sheet, [
      { top: 2, left: 1, bottom: MAX_ROW, right: 2 },
      { top: 0, left: 5, bottom: 20, right: MAX_COLUMN },
    ]);

    expect(result.pages.map((p) => [span(p.rows), span(p.cols)])).toEqual([
      [
        [2, 9],
        [1, 2],
      ],
      [
        [0, 20],
        [5, 9],
      ],
    ]);
  });

  it("keeps a whole-column print area on an empty sheet to its first row", () => {
    const result = layout(makeWorksheet(), [{ top: 0, left: 0, bottom: MAX_ROW, right: 1 }]);

    expect(result.pages).toEqual([{ rows: [0], cols: [0, 1] }]);
  });

  it("leaves out hidden rows and columns", () => {
    const sheet = block(4, 3, {
      rows: new Map([[1, { heightPt: null, hidden: true }]]),
      columns: [{ first: 1, last: 1, width: null, hidden: true }],
    });

    expect(layout(sheet).pages).toEqual([{ rows: [0, 2, 3], cols: [0, 2] }]);
  });

  it("gives a sheet whose content is all hidden one empty page", () => {
    const sheet = block(1, 1, { rows: new Map([[0, { heightPt: null, hidden: true }]]) });

    expect(layout(sheet).pages).toEqual([{ rows: [], cols: [] }]);
  });

  it("puts a row taller than the page on its own page", () => {
    const sheet = block(3, 1, {
      rows: new Map([[1, { heightPt: 2000, hidden: false }]]),
      print: { ...DEFAULT_PRINT, hasPageSetup: true },
    });

    expect(layout(sheet).pages.map((p) => p.rows)).toEqual([[0], [1], [2]]);
  });

  it("works with a custom grid", () => {
    const grid: SheetGrid = { columnWidthPt: () => 100, rowHeightPt: () => 100 };
    const sheet = block(10, 10, { print: { ...DEFAULT_PRINT, hasPageSetup: true } });

    expect(layoutSheet(sheet, grid, STYLES, []).pages).toHaveLength(6);
  });
});
