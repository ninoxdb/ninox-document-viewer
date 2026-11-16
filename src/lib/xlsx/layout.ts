import { A4_PAGE_SIZE, PX_PER_PT, type PageSizePt } from "../docx/pageGeometry";
import { MAX_COLUMN, MAX_ROW, type CellRange } from "./cellRef";
import type { CellFont, CellStyle } from "./styles";
import type { PrintSettings, Worksheet } from "./worksheet";

/** Page margins in points. */
export interface Margins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Excel's "Normal" margins: 0.7 in left and right, 0.75 in top and bottom. */
export const DEFAULT_MARGINS: Margins = { left: 50.4, right: 50.4, top: 54, bottom: 54 };

// Excel paper size codes → portrait size in points.
const PAPER_SIZES: Record<number, PageSizePt> = {
  1: { widthPt: 612, heightPt: 792 }, // Letter
  3: { widthPt: 792, heightPt: 1224 }, // Tabloid
  5: { widthPt: 612, heightPt: 1008 }, // Legal
  8: { widthPt: 841.89, heightPt: 1190.55 }, // A3
  9: A4_PAGE_SIZE,
  11: { widthPt: 419.53, heightPt: 595.28 }, // A5
  13: { widthPt: 515.91, heightPt: 728.5 }, // B5 (JIS)
};

const MIN_SCALE_PERCENT = 10;
const MAX_SCALE_PERCENT = 400;

/** Row and column sizes of a sheet at 100 %. */
export interface SheetGrid {
  /** Column width in points; 0 for hidden columns. */
  columnWidthPt(col: number): number;
  /** Row height in points; 0 for hidden rows. */
  rowHeightPt(row: number): number;
}

/** One printed page: the visible rows and columns on it, zero-based and ascending. */
export interface SheetPage {
  rows: number[];
  cols: number[];
}

/** How a sheet is split into pages. */
export interface SheetLayout {
  pageSize: PageSizePt;
  margins: Margins;
  /** Print scale, 1 = 100 %. */
  scale: number;
  /** Pages in print order. A sheet with nothing to print has one empty page. */
  pages: SheetPage[];
}

/**
 * The paper size a sheet prints on.
 *
 * @param print - The sheet's print settings.
 * @returns The page size in points, A4 when the paper size is unknown, swapped for landscape.
 */
export function pageSizeFor(print: PrintSettings): PageSizePt {
  const size = PAPER_SIZES[print.paperSize ?? 9] ?? A4_PAGE_SIZE;
  return print.orientation === "landscape"
    ? { widthPt: size.heightPt, heightPt: size.widthPt }
    : size;
}

/**
 * Width of the widest digit of a font in pixels, which Excel uses as the unit of column widths.
 * Approximated from the font size: 7 px for 11 pt Calibri.
 *
 * @param font - The workbook's default font.
 * @returns The digit width in pixels (at least 1).
 */
export function maxDigitWidthPx(font: CellFont): number {
  return Math.max(1, Math.round((7 * font.sizePt) / 11));
}

/**
 * Converts an Excel column width (in characters) to pixels, as Excel does.
 *
 * @param widthChars - Column width in characters of the default font's digit width.
 * @param digitWidthPx - See {@link maxDigitWidthPx}.
 * @returns The width in pixels.
 */
export function columnWidthPx(widthChars: number, digitWidthPx: number): number {
  return Math.trunc(((256 * widthChars + Math.trunc(128 / digitWidthPx)) / 256) * digitWidthPx);
}

/**
 * Builds the row and column size lookups of a sheet.
 *
 * @param sheet - The parsed worksheet.
 * @param defaultFont - Font of the workbook's default cell style.
 * @returns Size lookups in points at 100 %.
 */
export function createSheetGrid(sheet: Worksheet, defaultFont: CellFont): SheetGrid {
  const digit = maxDigitWidthPx(defaultFont);
  // Without defaultColWidth Excel shows 64 px for baseColWidth 8 with a 7 px digit (8.43
  // characters plus padding); other bases and fonts scale from that.
  const defaultWidthPx =
    sheet.defaultColumnWidth !== null
      ? columnWidthPx(sheet.defaultColumnWidth, digit)
      : Math.round((64 * sheet.baseColumnWidth * digit) / (8 * 7));
  const defaultWidthPt = defaultWidthPx / PX_PER_PT;
  const widths = new Map<number, number>();
  return {
    columnWidthPt(col) {
      let width = widths.get(col);
      if (width === undefined) {
        const info = sheet.columns.find((c) => c.first <= col && col <= c.last);
        width = info?.hidden
          ? 0
          : info?.width !== null && info?.width !== undefined
            ? columnWidthPx(info.width, digit) / PX_PER_PT
            : defaultWidthPt;
        widths.set(col, width);
      }
      return width;
    },
    rowHeightPt(row) {
      const info = sheet.rows.get(row);
      if (info?.hidden) return 0;
      return info?.heightPt ?? sheet.defaultRowHeightPt;
    },
  };
}

/**
 * The block of cells that has content: values, fills, borders and merged areas.
 *
 * @param sheet - The parsed worksheet.
 * @param styles - The workbook's cell styles.
 * @returns The used range, or `null` for an empty sheet.
 */
export function usedRange(sheet: Worksheet, styles: readonly CellStyle[]): CellRange | null {
  let range: CellRange | null = null;
  const include = (top: number, left: number, bottom: number, right: number) => {
    range = range
      ? {
          top: Math.min(range.top, top),
          left: Math.min(range.left, left),
          bottom: Math.max(range.bottom, bottom),
          right: Math.max(range.right, right),
        }
      : { top, left, bottom, right };
  };
  for (const cell of sheet.cells) {
    const style = styles[cell.styleIndex];
    const { left, right, top, bottom } = style?.border ?? {};
    if (cell.value || style?.fill || left || right || top || bottom) {
      include(cell.row, cell.col, cell.row, cell.col);
    }
  }
  for (const merge of sheet.merges) include(merge.top, merge.left, merge.bottom, merge.right);
  return range;
}

/** Splits visible rows or columns into page-sized bands. */
function splitBands(
  indexes: number[],
  size: (index: number) => number,
  available: number,
  breaks: readonly number[],
): number[][] {
  const bands: number[][] = [];
  let current: number[] = [];
  let used = 0;
  for (const index of indexes) {
    const extent = size(index);
    const previous = current[current.length - 1];
    const forced = previous !== undefined && breaks.some((b) => previous < b && b <= index);
    // An item larger than the page gets a page of its own and is clipped.
    if (current.length > 0 && (forced || used + extent > available + 0.01)) {
      bands.push(current);
      current = [];
      used = 0;
    }
    current.push(index);
    used += extent;
  }
  if (current.length > 0) bands.push(current);
  return bands;
}

function visible(first: number, last: number, size: (index: number) => number): number[] {
  const result: number[] = [];
  for (let i = first; i <= last; i++) if (size(i) > 0) result.push(i);
  return result;
}

/**
 * Splits a sheet into printed pages following its page setup: paper size, orientation,
 * margins, scale or fit-to-page, print areas, manual page breaks and page order.
 *
 * Sheets without a `<pageSetup>` print on A4 portrait, scaled so all columns fit the page width.
 *
 * @param sheet - The parsed worksheet.
 * @param grid - Its row and column sizes.
 * @param styles - The workbook's cell styles (to find formatted empty cells).
 * @param printAreas - The sheet's print areas; the used range when empty.
 * @returns The page layout.
 */
export function layoutSheet(
  sheet: Worksheet,
  grid: SheetGrid,
  styles: readonly CellStyle[],
  printAreas: readonly CellRange[],
): SheetLayout {
  const print: PrintSettings = sheet.print.hasPageSetup
    ? sheet.print
    : { ...sheet.print, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  const pageSize = pageSizeFor(print);
  const margins = print.margins ?? DEFAULT_MARGINS;
  const empty = { pageSize, margins, scale: 1, pages: [{ rows: [], cols: [] }] };

  const used = usedRange(sheet, styles);
  const areas = (printAreas.length > 0 ? printAreas : used ? [used] : []).map((area) => ({
    rows: visible(
      area.top,
      area.bottom === MAX_ROW ? Math.max(area.top, used?.bottom ?? area.top) : area.bottom,
      (r) => grid.rowHeightPt(r),
    ),
    cols: visible(
      area.left,
      area.right === MAX_COLUMN ? Math.max(area.left, used?.right ?? area.left) : area.right,
      (c) => grid.columnWidthPt(c),
    ),
  }));
  if (areas.length === 0) return empty;

  const width = Math.max(1, pageSize.widthPt - margins.left - margins.right);
  const height = Math.max(1, pageSize.heightPt - margins.top - margins.bottom);
  // Excel ignores manual page breaks when fitting to pages.
  const rowBreaks = print.fitToPage ? [] : print.rowBreaks;
  const colBreaks = print.fitToPage ? [] : print.colBreaks;
  const bandsAt = (scale: number) =>
    areas.map((area) => ({
      rows: splitBands(area.rows, (r) => grid.rowHeightPt(r), height / scale, rowBreaks),
      cols: splitBands(area.cols, (c) => grid.columnWidthPt(c), width / scale, colBreaks),
    }));
  const fits = (percent: number) =>
    bandsAt(percent / 100).every(
      (bands) =>
        (print.fitToWidth === 0 || bands.cols.length <= print.fitToWidth) &&
        (print.fitToHeight === 0 || bands.rows.length <= print.fitToHeight),
    );

  let percent: number;
  if (print.fitToPage) {
    // Fit-to-page never enlarges; find the largest whole percentage that fits.
    let low = MIN_SCALE_PERCENT;
    let high = 100;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(middle)) low = middle;
      else high = middle - 1;
    }
    percent = low;
  } else {
    percent = Math.min(MAX_SCALE_PERCENT, Math.max(MIN_SCALE_PERCENT, print.scale));
  }

  const scale = percent / 100;
  const pages = bandsAt(scale).flatMap(({ rows, cols }) =>
    print.pageOrder === "overThenDown"
      ? rows.flatMap((r) => cols.map((c) => ({ rows: r, cols: c })))
      : cols.flatMap((c) => rows.map((r) => ({ rows: r, cols: c }))),
  );
  return { pageSize, margins, scale, pages: pages.length > 0 ? pages : empty.pages };
}
