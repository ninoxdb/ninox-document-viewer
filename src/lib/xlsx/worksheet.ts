import { MAX_COLUMN, MAX_ROW, parseCellAddress, parseCellRange, type CellRange } from "./cellRef";
import {
  booleanAttribute,
  childNamed,
  childrenNamed,
  numberAttribute,
  parseXmlPart,
  stringItemText,
} from "./xml";

/** The stored value of a cell. Formulas are not evaluated; their cached result is used. */
export type CellValue =
  | { kind: "number"; value: number }
  | { kind: "text"; value: string }
  | { kind: "boolean"; value: boolean }
  | { kind: "error"; value: string };

/** A cell with a value, a style, or both. */
export interface SheetCell {
  row: number;
  col: number;
  /** `null` for cells that only carry formatting. */
  value: CellValue | null;
  /** Index into the workbook's cell styles. */
  styleIndex: number;
}

/** Width and visibility of a run of columns (`<col min max>`), zero-based and inclusive. */
export interface ColumnInfo {
  first: number;
  last: number;
  /** Width in characters of the default font, or `null` for the default width. */
  width: number | null;
  hidden: boolean;
}

/** Page setup and print options of a sheet. */
export interface PrintSettings {
  /** Whether the sheet has a `<pageSetup>` element at all. */
  hasPageSetup: boolean;
  /** Excel paper size code (9 = A4, 1 = Letter, …), or `null` if not set. */
  paperSize: number | null;
  orientation: "portrait" | "landscape";
  /** Print scale in percent, used unless `fitToPage` is set. */
  scale: number;
  fitToPage: boolean;
  /** Pages wide to fit to; 0 = no limit. */
  fitToWidth: number;
  /** Pages tall to fit to; 0 = no limit. */
  fitToHeight: number;
  pageOrder: "downThenOver" | "overThenDown";
  /** Page margins in points, or `null` for Excel's defaults. */
  margins: { left: number; right: number; top: number; bottom: number } | null;
  horizontalCentered: boolean;
  verticalCentered: boolean;
  gridLines: boolean;
  /** Zero-based rows that start a new page (manual page breaks). */
  rowBreaks: number[];
  /** Zero-based columns that start a new page. */
  colBreaks: number[];
}

/** The parts of a worksheet the viewer draws. */
export interface Worksheet {
  /** Cells in row-major order. */
  cells: SheetCell[];
  columns: ColumnInfo[];
  /** Row index → custom height in points and visibility; rows not listed use the defaults. */
  rows: Map<number, { heightPt: number | null; hidden: boolean }>;
  defaultRowHeightPt: number;
  /** `defaultColWidth` in characters, or `null`. */
  defaultColumnWidth: number | null;
  /** `baseColWidth` in characters (default 8). */
  baseColumnWidth: number;
  merges: CellRange[];
  showGridLines: boolean;
  print: PrintSettings;
}

/** Options for {@link parseWorksheet}. */
export interface WorksheetContext {
  sharedStrings: readonly string[];
  date1904: boolean;
}

/**
 * Reads the shared string table.
 *
 * @param xml - Text of `xl/sharedStrings.xml`, or `null` if the workbook has none.
 * @returns The strings in index order (rich text flattened to plain text).
 * @throws {XlsxRenderError} `corrupt` if the XML is malformed.
 */
export function parseSharedStrings(xml: string | null): string[] {
  if (xml === null) return [];
  return childrenNamed(parseXmlPart(xml, "xl/sharedStrings.xml"), "si").map(stringItemText);
}

/** Converts an ISO 8601 date (`t="d"` cells) to an Excel serial date. */
function isoToSerial(iso: string, date1904: boolean): number | null {
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) || !iso.includes("T") ? iso : `${iso}Z`;
  const time = Date.parse(withZone.includes("T") ? withZone : `${withZone}T00:00:00Z`);
  if (Number.isNaN(time)) return null;
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return (time - epoch) / 86_400_000;
}

function readValue(cell: Element, context: WorksheetContext): CellValue | null {
  const type = cell.getAttribute("t") ?? "n";
  const raw = childNamed(cell, "v")?.textContent ?? null;
  switch (type) {
    case "inlineStr": {
      const item = childNamed(cell, "is");
      return item ? { kind: "text", value: stringItemText(item) } : null;
    }
    case "s":
      if (raw === null) return null;
      return { kind: "text", value: context.sharedStrings[Number(raw)] ?? "" };
    case "str":
      return raw === null ? null : { kind: "text", value: raw };
    case "b":
      return raw === null ? null : { kind: "boolean", value: raw.trim() === "1" };
    case "e":
      return raw === null ? null : { kind: "error", value: raw };
    case "d": {
      const serial = raw === null ? null : isoToSerial(raw.trim(), context.date1904);
      return serial === null ? null : { kind: "number", value: serial };
    }
    default: {
      if (raw === null || raw.trim() === "") return null;
      const value = Number(raw);
      return Number.isFinite(value) ? { kind: "number", value } : { kind: "text", value: raw };
    }
  }
}

function readCells(sheetData: Element | null, context: WorksheetContext): SheetCell[] {
  const cells: SheetCell[] = [];
  let rowIndex = -1;
  for (const row of childrenNamed(sheetData, "row")) {
    const r = numberAttribute(row, "r");
    rowIndex = r !== undefined ? r - 1 : rowIndex + 1;
    if (rowIndex < 0 || rowIndex > MAX_ROW) continue;
    let colIndex = -1;
    for (const cell of childrenNamed(row, "c")) {
      const address = parseCellAddress(cell.getAttribute("r") ?? "");
      colIndex = address ? address.col : colIndex + 1;
      if (colIndex > MAX_COLUMN) continue;
      cells.push({
        row: address?.row ?? rowIndex,
        col: colIndex,
        value: readValue(cell, context),
        styleIndex: numberAttribute(cell, "s") ?? 0,
      });
    }
  }
  return cells;
}

function readRows(sheetData: Element | null): Worksheet["rows"] {
  const rows: Worksheet["rows"] = new Map();
  let rowIndex = -1;
  for (const row of childrenNamed(sheetData, "row")) {
    const r = numberAttribute(row, "r");
    rowIndex = r !== undefined ? r - 1 : rowIndex + 1;
    const height = numberAttribute(row, "ht");
    const hidden = booleanAttribute(row, "hidden", false);
    if (height !== undefined || hidden) {
      rows.set(rowIndex, { heightPt: height !== undefined && height >= 0 ? height : null, hidden });
    }
  }
  return rows;
}

function readColumns(root: Element): ColumnInfo[] {
  return childrenNamed(childNamed(root, "cols"), "col").flatMap((col): ColumnInfo[] => {
    const first = (numberAttribute(col, "min") ?? 0) - 1;
    const last = (numberAttribute(col, "max") ?? first + 1) - 1;
    if (first < 0 || last < first) return [];
    const width = numberAttribute(col, "width");
    return [
      {
        first,
        last: Math.min(last, MAX_COLUMN),
        width: width !== undefined && width >= 0 ? width : null,
        hidden: booleanAttribute(col, "hidden", false),
      },
    ];
  });
}

function readBreaks(root: Element, name: string): number[] {
  return childrenNamed(childNamed(root, name), "brk")
    .map((brk) => numberAttribute(brk, "id"))
    .filter((id): id is number => id !== undefined && id > 0)
    .sort((a, b) => a - b);
}

const INCH = 72;

function readPrintSettings(root: Element): PrintSettings {
  const setup = childNamed(root, "pageSetup");
  const options = childNamed(root, "printOptions");
  const margins = childNamed(root, "pageMargins");
  const fit = childNamed(childNamed(root, "sheetPr"), "pageSetUpPr");
  const margin = (side: string, fallback: number) =>
    Math.max(0, numberAttribute(margins, side) ?? fallback) * INCH;
  return {
    hasPageSetup: setup !== null,
    paperSize: numberAttribute(setup, "paperSize") ?? null,
    orientation: setup?.getAttribute("orientation") === "landscape" ? "landscape" : "portrait",
    scale: numberAttribute(setup, "scale") ?? 100,
    fitToPage: booleanAttribute(fit, "fitToPage", false),
    fitToWidth: Math.max(0, numberAttribute(setup, "fitToWidth") ?? 1),
    fitToHeight: Math.max(0, numberAttribute(setup, "fitToHeight") ?? 1),
    pageOrder:
      setup?.getAttribute("pageOrder") === "overThenDown" ? "overThenDown" : "downThenOver",
    margins: margins
      ? {
          left: margin("left", 0.7),
          right: margin("right", 0.7),
          top: margin("top", 0.75),
          bottom: margin("bottom", 0.75),
        }
      : null,
    horizontalCentered: booleanAttribute(options, "horizontalCentered", false),
    verticalCentered: booleanAttribute(options, "verticalCentered", false),
    gridLines: booleanAttribute(options, "gridLines", false),
    rowBreaks: readBreaks(root, "rowBreaks"),
    colBreaks: readBreaks(root, "colBreaks"),
  };
}

/**
 * Reads a worksheet part.
 *
 * @param xml - Text of the worksheet part.
 * @param context - Shared strings and the workbook's date system.
 * @returns The cells, dimensions, merges and print settings.
 * @throws {XlsxRenderError} `corrupt` if the XML is malformed.
 */
export function parseWorksheet(xml: string, context: WorksheetContext): Worksheet {
  const root = parseXmlPart(xml, "worksheet");
  const sheetData = childNamed(root, "sheetData");
  const format = childNamed(root, "sheetFormatPr");
  const view = childNamed(childNamed(root, "sheetViews"), "sheetView");
  return {
    cells: readCells(sheetData, context),
    columns: readColumns(root),
    rows: readRows(sheetData),
    defaultRowHeightPt: numberAttribute(format, "defaultRowHeight") ?? 15,
    defaultColumnWidth: numberAttribute(format, "defaultColWidth") ?? null,
    baseColumnWidth: numberAttribute(format, "baseColWidth") ?? 8,
    merges: childrenNamed(childNamed(root, "mergeCells"), "mergeCell").flatMap((merge) => {
      const range = parseCellRange(merge.getAttribute("ref") ?? "");
      return range ? [range] : [];
    }),
    showGridLines: booleanAttribute(view, "showGridLines", true),
    print: readPrintSettings(root),
  };
}
