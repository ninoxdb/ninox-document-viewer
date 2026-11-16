import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PrintSettings, SheetCell, Worksheet } from "../../../src/lib/xlsx/worksheet";
import { makeZip } from "../docx/factories";

const SAMPLE_XLSX = resolve(import.meta.dirname, "../documents/sample.xlsx");

const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";

/** Reads the synthetic workbook produced by `scripts/make-xlsx-fixture.ts`. */
export function loadSampleXlsx(): Uint8Array {
  return new Uint8Array(readFileSync(SAMPLE_XLSX));
}

/** Wraps sheet content (`<sheetData>`, `<cols>`, `<pageSetup>`, …) in a `<worksheet>` part. */
export function worksheetXml(content: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">${content}</worksheet>`;
}

/** Wraps rows in `<sheetData>`; each row is a list of `[ref, innerXml, attributes]` cells. */
export function sheetDataXml(rows: Record<number, [string, string, string?][]>): string {
  const body = Object.entries(rows)
    .map(
      ([row, cells]) =>
        `<row r="${row}">${cells
          .map(([ref, inner, attributes = ""]) => `<c r="${ref}"${attributes}>${inner}</c>`)
          .join("")}</row>`,
    )
    .join("");
  return `<sheetData>${body}</sheetData>`;
}

/** A `<styleSheet>` part from inner XML (`<numFmts>`, `<fonts>`, `<cellXfs>`, …). */
export function stylesXml(content: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${MAIN_NS}">${content}</styleSheet>`;
}

/** A `<sst>` shared strings part. */
export function sharedStringsXml(items: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${MAIN_NS}">${items.join("")}</sst>`;
}

/** A relationships part from `[id, type, target]` entries; `type` is the last URI segment. */
export function relationshipsXml(entries: [string, string, string, string?][]): string {
  const items = entries
    .map(
      ([id, type, target, mode]) =>
        `<Relationship Id="${id}" Type="${REL_NS}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ""}/>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${PACKAGE_REL_NS}">${items}</Relationships>`;
}

/** A `<workbook>` part listing sheets `rId1…rIdN` with optional extra content. */
export function workbookXml(
  sheets: { name: string; state?: string }[],
  extra = "",
  workbookPr = "",
): string {
  const items = sheets
    .map(
      (sheet, i) =>
        `<sheet name="${sheet.name}" sheetId="${i + 1}"${sheet.state ? ` state="${sheet.state}"` : ""} r:id="rId${i + 1}"/>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">${workbookPr}<sheets>${items}</sheets>${extra}</workbook>`;
}

/** Parts of a workbook built by {@link makeWorkbook}. */
export interface WorkbookParts {
  sheets: { name: string; xml: string; state?: string }[];
  styles?: string;
  sharedStrings?: string;
  /** Extra workbook content after `<sheets>`, e.g. `<definedNames>`. */
  definedNames?: string;
  workbookPr?: string;
}

/** Builds an XLSX archive with the given sheets and optional styles and shared strings. */
export async function makeWorkbook(parts: WorkbookParts): Promise<Uint8Array> {
  const relationships: [string, string, string][] = parts.sheets.map((_, i) => [
    `rId${i + 1}`,
    "worksheet",
    `worksheets/sheet${i + 1}.xml`,
  ]);
  const files: Record<string, string> = {
    "xl/workbook.xml": workbookXml(parts.sheets, parts.definedNames, parts.workbookPr),
  };
  parts.sheets.forEach((sheet, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = sheet.xml));
  if (parts.styles) {
    relationships.push(["rIdStyles", "styles", "styles.xml"]);
    files["xl/styles.xml"] = parts.styles;
  }
  if (parts.sharedStrings) {
    relationships.push(["rIdStrings", "sharedStrings", "/xl/sharedStrings.xml"]);
    files["xl/sharedStrings.xml"] = parts.sharedStrings;
  }
  files["xl/_rels/workbook.xml.rels"] = relationshipsXml(relationships);
  return makeZip(files);
}

/** Parses XML text into its document element, for testing the part parsers' helpers. */
export function xmlElement(xml: string): Element {
  return new DOMParser().parseFromString(xml, "application/xml").documentElement;
}

/** A parsed worksheet with Excel's defaults; override any field. */
export function makeWorksheet(overrides: Partial<Worksheet> = {}): Worksheet {
  return {
    cells: [],
    columns: [],
    rows: new Map(),
    defaultRowHeightPt: 15,
    defaultColumnWidth: null,
    baseColumnWidth: 8,
    merges: [],
    showGridLines: true,
    ...overrides,
    print: { ...DEFAULT_PRINT, ...overrides.print },
  };
}

/** Print settings of a sheet without `<pageSetup>`. */
export const DEFAULT_PRINT: PrintSettings = {
  hasPageSetup: false,
  paperSize: null,
  orientation: "portrait",
  scale: 100,
  fitToPage: false,
  fitToWidth: 1,
  fitToHeight: 1,
  pageOrder: "downThenOver",
  margins: null,
  horizontalCentered: false,
  verticalCentered: false,
  gridLines: false,
  rowBreaks: [],
  colBreaks: [],
};

/** A numeric cell at a zero-based position. */
export function numberCell(row: number, col: number, value: number, styleIndex = 0): SheetCell {
  return { row, col, value: { kind: "number", value }, styleIndex };
}

/** A text cell at a zero-based position. */
export function textCell(row: number, col: number, value: string, styleIndex = 0): SheetCell {
  return { row, col, value: { kind: "text", value }, styleIndex };
}
