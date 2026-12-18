import type { CellRange } from "./cellRef";
import { XlsxRenderError } from "./errors";
import type { SheetGrid, SheetLayout, SheetPage } from "./layout";
import type { FormatLocale, FormattedValue, NumberFormatter } from "./numberFormat";
import type { BorderEdge, BorderStyle, CellFont, CellStyle } from "./styles";
import type { SheetCell, Worksheet } from "./worksheet";

/** Class of each page's `<section>`; also the snapshot class prefix during PDF export. */
export const XLSX_PAGE_CLASS = "ndv-xlsx-page";

/**
 * Most table cells the viewer lays out for one workbook. Beyond this, the browser would need
 * minutes and gigabytes to open the file.
 */
export const MAX_RENDERED_CELLS = 500_000;

/** A sheet ready to be turned into HTML. */
export interface SheetHtmlInput {
  name: string;
  sheet: Worksheet;
  grid: SheetGrid;
  layout: SheetLayout;
}

/** One page of HTML. */
export interface PageHtml {
  /** Markup of the page's `<section>`. */
  html: string;
  widthPt: number;
  heightPt: number;
}

/** The HTML of a whole workbook. */
export interface WorkbookHtml {
  /** Stylesheet for the cell styles used; scoped to {@link XLSX_PAGE_CLASS}. */
  css: string;
  /** Pages of all sheets in tab order. */
  pages: PageHtml[];
  /** Each sheet with the index of its first page. */
  sheets: { name: string; firstPage: number }[];
}

/** Options for {@link buildWorkbookHtml}. */
export interface WorkbookHtmlOptions {
  styles: readonly CellStyle[];
  formatter: NumberFormatter;
  /** Language of TRUE/FALSE. */
  locale: FormatLocale;
  /** Defaults to {@link MAX_RENDERED_CELLS}. */
  maxCells?: number;
}

/** TRUE and FALSE as the viewer shows them, per reader locale. */
export const BOOLEAN_TEXT: Record<FormatLocale, [string, string]> = {
  "en-US": ["FALSE", "TRUE"],
  "en-GB": ["FALSE", "TRUE"],
  "de-DE": ["FALSCH", "WAHR"],
  "es-ES": ["FALSO", "VERDADERO"],
  "fr-FR": ["FAUX", "VRAI"],
  "it-IT": ["FALSO", "VERO"],
  "ca-ES": ["FALS", "CERT"],
  "pl-PL": ["FAŁSZ", "PRAWDA"],
  "ru-RU": ["ЛОЖЬ", "ИСТИНА"],
  "zh-CN": ["FALSE", "TRUE"],
  "zh-TW": ["FALSE", "TRUE"],
};

const BORDER_CSS: Record<BorderStyle, string> = {
  hair: "0.5pt dotted",
  thin: "0.75pt solid",
  medium: "1.5pt solid",
  thick: "2.25pt solid",
  dashed: "0.75pt dashed",
  dotted: "0.75pt dotted",
  double: "2.25pt double",
  mediumDashed: "1.5pt dashed",
  dashDot: "0.75pt dashed",
  mediumDashDot: "1.5pt dashed",
  dashDotDot: "0.75pt dashed",
  mediumDashDotDot: "1.5pt dashed",
  slantDashDot: "1.5pt dashed",
};

/** Indent per level, about three characters of the default font. */
const INDENT_PT = 7.5;

const pt = (value: number) => `${Number(value.toFixed(2))}pt`;
const cellKey = (row: number, col: number) => row * 16_384 + col;

/**
 * Escapes text for HTML element content and double-quoted attributes.
 *
 * @param text - Raw text.
 * @returns The escaped text.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * CSS `font-family` value for a font named in a workbook. Characters that could end the string
 * or the declaration are removed, so a crafted file cannot inject CSS.
 *
 * @param family - Font name from the workbook.
 * @returns The family list with fallbacks.
 */
export function fontFamilyCss(family: string): string {
  const safe = family.replace(/[^\p{L}\p{N} _.-]/gu, "").trim();
  // Carlito has Calibri's metrics, so text fits the columns as in Excel where it is installed.
  const metric = safe.toLowerCase() === "calibri" ? ", Carlito" : "";
  return `${safe ? `"${safe}"` : "Calibri"}${metric}, "Noto Sans", Arial, sans-serif`;
}

/** Font declarations; with `base`, only those that differ from the table's font. */
function fontCss(font: CellFont, base?: CellFont): string {
  const decorations = [
    font.underline !== "none" ? "underline" : "",
    font.strike ? "line-through" : "",
  ].filter(Boolean);
  const differs = (key: keyof CellFont) => !base || font[key] !== base[key];
  return [
    differs("family") ? `font-family:${fontFamilyCss(font.family)}` : "",
    differs("sizePt") ? `font-size:${pt(font.sizePt)}` : "",
    differs("bold") ? `font-weight:${font.bold ? 700 : 400}` : "",
    differs("italic") ? `font-style:${font.italic ? "italic" : "normal"}` : "",
    differs("underline") || differs("strike")
      ? `text-decoration:${decorations.length > 0 ? decorations.join(" ") : "none"}${font.underline === "double" ? " double" : ""}`
      : "",
    differs("color") ? `color:${font.color ?? "#000"}` : "",
  ]
    .filter(Boolean)
    .join(";");
}

function edgeCss(side: string, edge: BorderEdge | null): string {
  return edge ? `border-${side}:${BORDER_CSS[edge.style]} ${edge.color ?? "#000"}` : "";
}

function styleCss(style: CellStyle, base: CellFont): string {
  const { horizontal, vertical, indent } = style;
  return [
    fontCss(style.font, base),
    style.fill ? `background-color:${style.fill}` : "",
    horizontal !== "general" ? `text-align:${horizontal}` : "",
    vertical !== "bottom" ? `vertical-align:${vertical === "center" ? "middle" : "top"}` : "",
    style.wrap ? "white-space:pre-wrap;overflow-wrap:break-word" : "",
    indent > 0
      ? `padding-${horizontal === "right" ? "right" : "left"}:${pt(indent * INDENT_PT + 1.5)}`
      : "",
    edgeCss("left", style.border.left),
    edgeCss("right", style.border.right),
    edgeCss("top", style.border.top),
    edgeCss("bottom", style.border.bottom),
  ]
    .filter(Boolean)
    .join(";");
}

/**
 * The stylesheet for the pages: base rules plus one class per used cell style (`x<index>`) and,
 * for merged cells, classes taking only the right (`r<index>`) or bottom (`b<index>`) border.
 */
function workbookCss(styles: readonly CellStyle[], used: Set<number>, edges: Set<string>): string {
  const page = `.${XLSX_PAGE_CLASS}`;
  const base = styles[0];
  const rules = [
    `${page}{box-sizing:border-box;overflow:hidden;background:#fff;color:#000;position:relative}`,
    `${page} .ndv-xlsx-sheet{transform-origin:0 0}`,
    `${page} table{border-collapse:collapse;table-layout:fixed;${fontCss(base.font)}}`,
    `${page} td{padding:0 1.5pt;white-space:pre;overflow:hidden;vertical-align:bottom;line-height:1.2}`,
    `${page} td>div{max-height:var(--h);overflow:hidden}`,
    `${page} td.o{overflow:visible}`,
    `${page} .ar{text-align:right}`,
    `${page} .ac{text-align:center}`,
    `:where(${page} .ndv-xlsx-print-grid) td{border:0.5pt solid #bfbfbf}`,
  ];
  for (const index of [...used].sort((a, b) => a - b)) {
    const css = styleCss(styles[index], base.font);
    if (css) rules.push(`${page} .x${index}{${css}}`);
  }
  for (const edge of [...edges].sort()) {
    const style = styles[Number(edge.slice(1))];
    const css =
      edge[0] === "r"
        ? edgeCss("right", style.border.right)
        : edgeCss("bottom", style.border.bottom);
    if (css) rules.push(`${page} .${edge}{${css}}`);
  }
  return rules.join("\n");
}

interface CellDisplay extends FormattedValue {
  /** Alignment class for `general` alignment: numbers right, booleans and errors centred. */
  align: "" | "ar" | "ac";
  isText: boolean;
}

function display(
  cell: SheetCell,
  style: CellStyle,
  options: WorkbookHtmlOptions,
): CellDisplay | null {
  const { value } = cell;
  if (!value) return null;
  const general = style.horizontal === "general";
  switch (value.kind) {
    case "number":
      return {
        ...options.formatter.formatNumber(value.value, style.numberFormat),
        align: general ? "ar" : "",
        isText: false,
      };
    case "text":
      return {
        ...options.formatter.formatText(value.value, style.numberFormat),
        align: "",
        isText: true,
      };
    case "boolean":
      return {
        text: BOOLEAN_TEXT[options.locale][value.value ? 1 : 0],
        color: null,
        align: general ? "ac" : "",
        isText: false,
      };
    case "error":
      return { text: value.value, color: null, align: general ? "ac" : "", isText: false };
  }
}

interface MergeOnPage {
  rowSpan: number;
  colSpan: number;
  heightPt: number;
  /** Whether this page shows the merge's top-left cell (and so its content). */
  ownsContent: boolean;
  range: CellRange;
}

interface SheetIndex {
  cells: Map<number, SheetCell>;
  firstVisibleRow: (range: CellRange) => number;
  firstVisibleCol: (range: CellRange) => number;
}

function indexSheet(input: SheetHtmlInput): SheetIndex {
  const cells = new Map<number, SheetCell>();
  for (const cell of input.sheet.cells) cells.set(cellKey(cell.row, cell.col), cell);
  const first = (from: number, to: number, size: (i: number) => number) => {
    for (let i = from; i <= to; i++) if (size(i) > 0) return i;
    return from;
  };
  return {
    cells,
    firstVisibleRow: (r) => first(r.top, r.bottom, (i) => input.grid.rowHeightPt(i)),
    firstVisibleCol: (r) => first(r.left, r.right, (i) => input.grid.columnWidthPt(i)),
  };
}

function mergesOnPage(input: SheetHtmlInput, index: SheetIndex, page: SheetPage) {
  const anchors = new Map<number, MergeOnPage>();
  const covered = new Set<number>();
  for (const range of input.sheet.merges) {
    const rows = page.rows.filter((r) => r >= range.top && r <= range.bottom);
    const cols = page.cols.filter((c) => c >= range.left && c <= range.right);
    if (rows.length === 0 || cols.length === 0) continue;
    anchors.set(cellKey(rows[0], cols[0]), {
      rowSpan: rows.length,
      colSpan: cols.length,
      heightPt: rows.reduce((sum, r) => sum + input.grid.rowHeightPt(r), 0),
      ownsContent:
        rows[0] === index.firstVisibleRow(range) && cols[0] === index.firstVisibleCol(range),
      range,
    });
    for (const r of rows) {
      for (const c of cols) if (r !== rows[0] || c !== cols[0]) covered.add(cellKey(r, c));
    }
  }
  return { anchors, covered };
}

interface PageContext {
  input: SheetHtmlInput;
  index: SheetIndex;
  options: WorkbookHtmlOptions;
  used: Set<number>;
  edges: Set<string>;
}

function styleAt(context: PageContext, row: number, col: number): number {
  const index = context.index.cells.get(cellKey(row, col))?.styleIndex ?? 0;
  return context.options.styles[index] ? index : 0;
}

function renderCell(
  context: PageContext,
  row: number,
  col: number,
  page: SheetPage,
  position: number,
  merges: ReturnType<typeof mergesOnPage>,
): string {
  const key = cellKey(row, col);
  if (merges.covered.has(key)) return "";
  const merge = merges.anchors.get(key);
  // A merged block takes the content and style of its top-left cell.
  const sourceRow = merge ? merge.range.top : row;
  const sourceCol = merge ? merge.range.left : col;
  const styleIndex = styleAt(context, sourceRow, sourceCol);
  const style = context.options.styles[styleIndex];
  context.used.add(styleIndex);
  const classes = [`x${styleIndex}`];
  const attributes: string[] = [];
  if (merge) {
    if (merge.colSpan > 1) attributes.push(` colspan="${merge.colSpan}"`);
    if (merge.rowSpan > 1) attributes.push(` rowspan="${merge.rowSpan}"`);
    // The merge's outer right and bottom borders are stored on the cells along those edges.
    const right = styleAt(context, merge.range.top, merge.range.right);
    const bottom = styleAt(context, merge.range.bottom, merge.range.left);
    for (const edge of [
      right !== styleIndex ? `r${right}` : "",
      bottom !== styleIndex ? `b${bottom}` : "",
    ]) {
      if (!edge) continue;
      context.edges.add(edge);
      classes.push(edge);
    }
  }
  const cell =
    merge && !merge.ownsContent
      ? undefined
      : context.index.cells.get(cellKey(sourceRow, sourceCol));
  const shown = cell ? display(cell, style, context.options) : null;
  const divStyles = merge ? [`--h:${pt(merge.heightPt)}`] : [];
  if (shown) {
    if (shown.align) classes.push(shown.align);
    if (shown.color) divStyles.push(`color:${shown.color}`);
    const width =
      !merge && shown.isText ? overflowWidth(context, row, page, position, style, merges) : 0;
    if (width > 0) {
      classes.push("o");
      divStyles.push(`width:${pt(width)}`);
    }
  }
  const text = shown ? (style.wrap ? shown.text : shown.text.replace(/\r?\n/g, " ")) : "";
  const div = shown
    ? `<div${divStyles.length > 0 ? ` style="${divStyles.join(";")}"` : ""}>${escapeHtml(text)}</div>`
    : "";
  return `<td class="${classes.join(" ")}"${attributes.join("")}>${div}</td>`;
}

/**
 * Width a left-aligned, unwrapped text may spill into: its own column plus the empty columns to
 * its right on the page, as Excel draws it. 0 when it cannot spill.
 */
function overflowWidth(
  context: PageContext,
  row: number,
  page: SheetPage,
  position: number,
  style: CellStyle,
  merges: ReturnType<typeof mergesOnPage>,
): number {
  if (style.wrap || (style.horizontal !== "general" && style.horizontal !== "left")) return 0;
  const { grid } = context.input;
  let width = grid.columnWidthPt(page.cols[position]);
  let spilled = false;
  for (let i = position + 1; i < page.cols.length; i++) {
    const key = cellKey(row, page.cols[i]);
    if (context.index.cells.get(key)?.value) break;
    if (merges.anchors.has(key) || merges.covered.has(key)) break;
    width += grid.columnWidthPt(page.cols[i]);
    spilled = true;
  }
  return spilled ? width : 0;
}

function renderPage(
  context: PageContext,
  page: SheetPage,
  pageNumber: number,
  pageCount: number,
): PageHtml {
  const { input } = context;
  const { layout, grid, sheet } = input;
  const { pageSize, margins, scale } = layout;
  const merges = mergesOnPage(input, context.index, page);
  const tableWidth = page.cols.reduce((sum, c) => sum + grid.columnWidthPt(c), 0);
  const tableHeight = page.rows.reduce((sum, r) => sum + grid.rowHeightPt(r), 0);
  const availableWidth = pageSize.widthPt - margins.left - margins.right;
  const availableHeight = pageSize.heightPt - margins.top - margins.bottom;
  const offsetX = sheet.print.horizontalCentered
    ? Math.max(0, (availableWidth - tableWidth * scale) / 2)
    : 0;
  const offsetY = sheet.print.verticalCentered
    ? Math.max(0, (availableHeight - tableHeight * scale) / 2)
    : 0;

  const columns = page.cols.map((c) => `<col style="width:${pt(grid.columnWidthPt(c))}">`).join("");
  const rows = page.rows
    .map((row) => {
      const height = pt(grid.rowHeightPt(row));
      const cells = page.cols
        .map((col, position) => renderCell(context, row, col, page, position, merges))
        .join("");
      return `<tr style="height:${height};--h:${height}">${cells}</tr>`;
    })
    .join("");
  const tableClasses = [
    "ndv-xlsx-table",
    sheet.showGridLines ? "ndv-xlsx-view-grid" : "",
    sheet.print.gridLines ? "ndv-xlsx-print-grid" : "",
  ].filter(Boolean);
  const table =
    page.rows.length > 0 && page.cols.length > 0
      ? `<table class="${tableClasses.join(" ")}" aria-label="${escapeHtml(`${input.name} – ${pageNumber}/${pageCount}`)}" style="width:${pt(tableWidth)}"><colgroup>${columns}</colgroup><tbody>${rows}</tbody></table>`
      : "";
  const sheetStyle = [
    `width:${pt(tableWidth)}`,
    scale !== 1 ? `transform:scale(${scale})` : "",
    offsetX > 0 ? `margin-left:${pt(offsetX)}` : "",
    offsetY > 0 ? `margin-top:${pt(offsetY)}` : "",
  ].filter(Boolean);
  const sectionStyle = [
    `width:${pt(pageSize.widthPt)}`,
    `min-height:${pt(pageSize.heightPt)}`,
    `height:${pt(pageSize.heightPt)}`,
    `padding:${pt(margins.top)} ${pt(margins.right)} ${pt(margins.bottom)} ${pt(margins.left)}`,
  ];
  const paper = `${Math.round(pageSize.widthPt)}x${Math.round(pageSize.heightPt)}`;
  return {
    html:
      `<section class="${XLSX_PAGE_CLASS}" data-paper="${paper}" style="${sectionStyle.join(";")}">` +
      `<div class="ndv-xlsx-sheet" style="${sheetStyle.join(";")}">${table}</div></section>`,
    widthPt: pageSize.widthPt,
    heightPt: pageSize.heightPt,
  };
}

/**
 * Builds the HTML pages of a workbook: one `<section>` per printed page, each holding an HTML
 * table of the page's cells with formatted values, styles and merged cells.
 *
 * All workbook text is escaped and style values are validated, so the markup is safe to insert
 * with `innerHTML`.
 *
 * @param sheets - Parsed and laid-out sheets in tab order.
 * @param options - Cell styles, number formatter, locale and size limit.
 * @returns Pages, the stylesheet they need, and the first page of each sheet.
 * @throws {XlsxRenderError} `too-large` if the pages would hold more than `maxCells` cells.
 */
export function buildWorkbookHtml(
  sheets: readonly SheetHtmlInput[],
  options: WorkbookHtmlOptions,
): WorkbookHtml {
  const maxCells = options.maxCells ?? MAX_RENDERED_CELLS;
  const cellCount = sheets.reduce(
    (sum, s) => sum + s.layout.pages.reduce((n, p) => n + p.rows.length * p.cols.length, 0),
    0,
  );
  if (cellCount > maxCells) {
    throw new XlsxRenderError(
      "too-large",
      `The workbook has ${cellCount} cells to show; the viewer shows at most ${maxCells}.`,
    );
  }
  const used = new Set<number>([0]);
  const edges = new Set<string>();
  const pages: PageHtml[] = [];
  const firstPages: WorkbookHtml["sheets"] = [];
  for (const input of sheets) {
    const context: PageContext = { input, index: indexSheet(input), options, used, edges };
    firstPages.push({ name: input.name, firstPage: pages.length });
    const count = input.layout.pages.length;
    input.layout.pages.forEach((page, i) => pages.push(renderPage(context, page, i + 1, count)));
  }
  return { css: workbookCss(options.styles, used, edges), pages, sheets: firstPages };
}
