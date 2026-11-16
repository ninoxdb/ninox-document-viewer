import { parseThemeColors } from "./colors";
import { assertXlsx } from "./detect";
import { XlsxRenderError, toXlsxRenderError } from "./errors";
import { buildWorkbookHtml, type SheetHtmlInput, type WorkbookHtml } from "./html";
import { createSheetGrid, layoutSheet } from "./layout";
import { createNumberFormatter, type FormatLocale } from "./numberFormat";
import { readXlsxPackage, type PackageLimits } from "./package";
import { parseStyles } from "./styles";
import { parseWorkbook } from "./workbook";
import { parseSharedStrings, parseWorksheet } from "./worksheet";

/** Options for {@link xlsxToHtml}. */
export interface XlsxHtmlOptions {
  /** Reader locale: number separators, month names, TRUE/FALSE, built-in date formats. */
  locale: FormatLocale;
  /** Most table cells to lay out; see `MAX_RENDERED_CELLS`. */
  maxCells?: number;
  /** Archive size limits; see `DEFAULT_PACKAGE_LIMITS`. */
  limits?: PackageLimits;
}

function toUint8Array(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

/**
 * Converts an XLSX workbook into printable HTML pages, without a browser layout pass.
 *
 * Visible worksheets are shown in tab order, each split into pages by its page setup. Cell values
 * are the values Excel saved (formulas are not recalculated). Pictures, charts, comments and
 * conditional formatting are not shown.
 *
 * @param bytes - The XLSX file contents.
 * @param options - Locale and limits.
 * @returns The pages, their stylesheet and each sheet's first page.
 * @throws {XlsxRenderError} `encrypted-or-legacy`, `not-xlsx`, `too-large` or `corrupt`.
 * @example
 * ```ts
 * const { css, pages, sheets } = xlsxToHtml(bytes, { locale: "en-US" });
 * ```
 */
export function xlsxToHtml(
  bytes: ArrayBuffer | Uint8Array,
  options: XlsxHtmlOptions,
): WorkbookHtml {
  const data = toUint8Array(bytes);
  assertXlsx(data);
  try {
    const parts = readXlsxPackage(data, options.limits);
    const part = (path: string | null) => (path ? (parts.get(path) ?? null) : null);
    const workbookXml = part("xl/workbook.xml");
    if (workbookXml === null) throw new XlsxRenderError("corrupt", "xl/workbook.xml is missing.");
    const workbook = parseWorkbook(workbookXml, part("xl/_rels/workbook.xml.rels"));
    const themeColors = parseThemeColors(part(workbook.themePath));
    const { cellStyles } = parseStyles(part(workbook.stylesPath), themeColors, options.locale);
    const sharedStrings = parseSharedStrings(part(workbook.sharedStringsPath));
    const formatter = createNumberFormatter(options.locale, workbook.date1904);

    const sheets = workbook.sheets
      .filter((entry) => !entry.hidden)
      .map((entry): SheetHtmlInput => {
        const xml = part(entry.path);
        if (xml === null) {
          throw new XlsxRenderError("corrupt", `The worksheet ${entry.path} is missing.`);
        }
        const sheet = parseWorksheet(xml, { sharedStrings, date1904: workbook.date1904 });
        const grid = createSheetGrid(sheet, cellStyles[0].font);
        const layout = layoutSheet(sheet, grid, cellStyles, entry.printAreas);
        return { name: entry.name, sheet, grid, layout };
      });
    if (sheets.length === 0) {
      throw new XlsxRenderError("corrupt", "The workbook has no visible worksheets.");
    }
    return buildWorkbookHtml(sheets, {
      styles: cellStyles,
      formatter,
      locale: options.locale,
      maxCells: options.maxCells,
    });
  } catch (cause) {
    throw toXlsxRenderError(cause);
  }
}
