/**
 * Writes `samples/documents/budget.xlsx`, a fictional club budget for the demo: a formatted
 * summary sheet (merged title, currency, percent and date formats, totals with formulas and their
 * cached values, wrapped text), a monthly attendance log long enough to span several pages, and a
 * hidden sheet. Everything is generated here, so the file contains no real data and can be
 * rebuilt byte-for-byte.
 *
 * Run from the repo root: `node scripts/demo/make-xlsx.ts` (Node 24 strips the types).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import JSZip from "jszip";
import { CLUB, FIXED_DATE } from "./art.ts";

const OUTPUT = resolve(import.meta.dirname, "../../samples/documents/budget.xlsx");

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS_MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const NS_R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument";

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Excel serial date (1900 system) of a calendar day. */
function serial(year: number, month: number, day: number): number {
  return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

function column(index: number): string {
  return String.fromCharCode(65 + index);
}

// ------------------------------------------------------------------ shared strings

const strings: string[] = [];
function sharedString(text: string): number {
  const existing = strings.indexOf(text);
  if (existing >= 0) return existing;
  strings.push(text);
  return strings.length - 1;
}

type Value = string | number | { bool: boolean } | { error: string } | { inline: string };
interface Cell {
  value?: Value;
  style?: number;
  formula?: string;
}

function cellXml(ref: string, cell: Cell): string {
  const style = cell.style ? ` s="${cell.style}"` : "";
  const formula = cell.formula ? `<f>${escapeXml(cell.formula)}</f>` : "";
  const { value } = cell;
  if (value === undefined) return `<c r="${ref}"${style}/>`;
  if (typeof value === "number") return `<c r="${ref}"${style}>${formula}<v>${value}</v></c>`;
  if (typeof value === "string") {
    return `<c r="${ref}"${style} t="s">${formula}<v>${sharedString(value)}</v></c>`;
  }
  if ("bool" in value) return `<c r="${ref}"${style} t="b"><v>${value.bool ? 1 : 0}</v></c>`;
  if ("error" in value) return `<c r="${ref}"${style} t="e">${formula}<v>${value.error}</v></c>`;
  return `<c r="${ref}"${style} t="inlineStr"><is><t>${escapeXml(value.inline)}</t></is></c>`;
}

function rowXml(row: number, cells: (Cell | null)[], height?: number): string {
  const ht = height ? ` ht="${height}" customHeight="1"` : "";
  const content = cells
    .map((cell, i) => (cell ? cellXml(`${column(i)}${row}`, cell) : ""))
    .join("");
  return `<row r="${row}"${ht}>${content}</row>`;
}

// ------------------------------------------------------------------ styles

// Style indexes (cellXfs).
const S = {
  title: 1,
  header: 2,
  integer: 3,
  currency: 4,
  percent: 5,
  date: 6,
  totalLabel: 7,
  totalInteger: 8,
  totalCurrency: 9,
  wrapped: 10,
  change: 11,
  shortDate: 12,
} as const;

const stylesXml = `${XML_HEADER}<styleSheet ${NS_MAIN}>
<numFmts count="4">
<numFmt numFmtId="164" formatCode="#,##0.00\\ [$€-407]"/>
<numFmt numFmtId="165" formatCode="0.0%"/>
<numFmt numFmtId="166" formatCode="yyyy\\-mm\\-dd"/>
<numFmt numFmtId="167" formatCode="#,##0;[Red]\\-#,##0"/>
</numFmts>
<fonts count="3">
<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>
<font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>
<font><b/><sz val="14"/><color rgb="FF1F4E79"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor theme="4" tint="0.79998168889431442"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border>
<border><left/><right/><top style="double"><color auto="1"/></top><bottom/><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="13">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="3" fontId="1" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const themeXml = `${XML_HEADER}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme"><a:themeElements>
<a:clrScheme name="Office">
<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>
<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="44546A"/></a:dk2>
<a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
<a:accent1><a:srgbClr val="4472C4"/></a:accent1>
<a:accent2><a:srgbClr val="ED7D31"/></a:accent2>
<a:accent3><a:srgbClr val="A5A5A5"/></a:accent3>
<a:accent4><a:srgbClr val="FFC000"/></a:accent4>
<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5>
<a:accent6><a:srgbClr val="70AD47"/></a:accent6>
<a:hlink><a:srgbClr val="0563C1"/></a:hlink>
<a:folHlink><a:srgbClr val="954F72"/></a:folHlink>
</a:clrScheme>
<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements></a:theme>`;

// ------------------------------------------------------------------ sheets

// category, planned, actual, day of March 2026 the line was last updated
const lines: [string, number, number, number][] = [
  ["Huts and accommodation", 6200, 5980, 14],
  ["Transport", 3400, 3710, 15],
  ["Equipment", 2800, 2650, 16],
  ["Insurance", 1900, 1900, 17],
  ["Training and first aid", 1500, 1675, 18],
];
const totalPlanned = lines.reduce((sum, line) => sum + line[1], 0);
const totalActual = lines.reduce((sum, line) => sum + line[2], 0);
const FIRST = 4;
const LAST = FIRST + lines.length - 1;
const TOTAL = LAST + 1;

const summaryRows = [
  rowXml(1, [{ value: `${CLUB}: Budget 2026`, style: S.title }, ...Array<Cell>(5).fill({ style: S.title })], 24),
  rowXml(
    3,
    ["Category", "Planned", "Actual", "Share", "Updated", "Variance"].map((value) => ({
      value,
      style: S.header,
    })),
  ),
  ...lines.map(([name, planned, actual, day], i) => {
    const row = FIRST + i;
    return rowXml(row, [
      { value: name },
      { value: planned, style: S.currency },
      { value: actual, style: S.currency },
      { value: actual / totalActual, style: S.percent, formula: `C${row}/$C$${TOTAL}` },
      { value: serial(2026, 3, day), style: S.date },
      { value: actual - planned, style: S.change, formula: `C${row}-B${row}` },
    ]);
  }),
  rowXml(TOTAL, [
    { value: "Total", style: S.totalLabel },
    { value: totalPlanned, style: S.totalCurrency, formula: `SUM(B${FIRST}:B${LAST})` },
    { value: totalActual, style: S.totalCurrency, formula: `SUM(C${FIRST}:C${LAST})` },
    { value: 1, style: S.percent, formula: `SUM(D${FIRST}:D${LAST})` },
    null,
    { value: totalActual - totalPlanned, style: S.change, formula: `SUM(F${FIRST}:F${LAST})` },
  ]),
  rowXml(TOTAL + 2, [{ value: "All figures are fictional.\nThey only show what the viewer can display.", style: S.wrapped }, ...Array<Cell>(5).fill({ style: S.wrapped })], 30),
  rowXml(TOTAL + 3, Array<Cell>(6).fill({ style: S.wrapped }), 30),
  rowXml(TOTAL + 5, [{ value: "Variance is actual minus planned; red numbers are savings. A long note like this one spills over into the empty cells next to it." }]),
  rowXml(TOTAL + 7, [{ value: "Approved by the board" }, { value: { bool: true } }]),
  rowXml(TOTAL + 8, [{ value: "Currency" }, { value: { inline: "EUR" } }]),
]; // prettier-ignore

const summaryXml = `${XML_HEADER}<worksheet ${NS_MAIN} ${NS_R}>
<dimension ref="A1:F${TOTAL + 8}"/>
<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>
<col min="1" max="1" width="28.7109375" customWidth="1"/>
<col min="2" max="2" width="16.7109375" customWidth="1"/>
<col min="3" max="3" width="16.7109375" customWidth="1"/>
<col min="4" max="4" width="9.140625" customWidth="1"/>
<col min="5" max="5" width="12.7109375" customWidth="1"/>
<col min="6" max="6" width="10.7109375" customWidth="1"/>
</cols>
<sheetData>${summaryRows.join("")}</sheetData>
<mergeCells count="2"><mergeCell ref="A1:F1"/><mergeCell ref="A${TOTAL + 2}:F${TOTAL + 3}"/></mergeCells>
<printOptions horizontalCentered="1"/>
<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape"/>
</worksheet>`;

const LOG_ROWS = 60;
const TRIPS = [
  "Lake Circuit",
  "Old Mill Trail",
  "Larch Ridge",
  "Hut weekend",
  "Meadow loop",
  "First-aid day",
];
const logRows = [
  rowXml(
    1,
    ["Date", "Trip", "Hikers", "Income"].map((value) => ({ value, style: S.header })),
  ),
  ...Array.from({ length: LOG_ROWS }, (_, i) => {
    const hikers = 6 + ((i * 7) % 15);
    return rowXml(i + 2, [
      { value: serial(2026, 4, 4) + i * 7, style: S.shortDate },
      { value: TRIPS[i % TRIPS.length] },
      { value: hikers, style: S.integer },
      { value: hikers * 12.5, style: S.currency },
    ]);
  }),
];

const logXml = `${XML_HEADER}<worksheet ${NS_MAIN} ${NS_R}>
<dimension ref="A1:D${LOG_ROWS + 1}"/>
<sheetViews><sheetView workbookViewId="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>
<col min="1" max="1" width="12.7109375" customWidth="1"/>
<col min="2" max="2" width="20.7109375" customWidth="1"/>
<col min="4" max="4" width="12.7109375" customWidth="1"/>
</cols>
<sheetData>${logRows.join("")}</sheetData>
<printOptions gridLines="1"/>
<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
</worksheet>`;

const hiddenXml = `${XML_HEADER}<worksheet ${NS_MAIN} ${NS_R}>
<sheetData>${rowXml(1, [{ value: "Archived note on a hidden sheet" }])}</sheetData>
</worksheet>`;

const workbookXml = `${XML_HEADER}<workbook ${NS_MAIN} ${NS_R}>
<workbookPr defaultThemeVersion="166925"/>
<bookViews><workbookView activeTab="0"/></bookViews>
<sheets>
<sheet name="Summary" sheetId="1" r:id="rId1"/>
<sheet name="Attendance" sheetId="2" r:id="rId2"/>
<sheet name="Archive" sheetId="3" state="hidden" r:id="rId3"/>
</sheets>
<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Summary!$A$1:$F$${TOTAL + 8}</definedName></definedNames>
</workbook>`;

function relationships(entries: [string, string, string][]): string {
  const items = entries
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join("");
  return `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
}

// Shared strings are collected while the sheets are built, so this runs last.
function sharedStringsXml(): string {
  const items = strings
    .map((text) => `<si><t xml:space="preserve">${escapeXml(text)}</t></si>`)
    .join("");
  return `${XML_HEADER}<sst ${NS_MAIN} count="${strings.length}" uniqueCount="${strings.length}">${items}</sst>`;
}

const contentTypesXml = `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="${CT}.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="${CT}.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet3.xml" ContentType="${CT}.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/theme/theme1.xml" ContentType="${CT}.theme+xml"/>
<Override PartName="/xl/styles.xml" ContentType="${CT}.spreadsheetml.styles+xml"/>
<Override PartName="/xl/sharedStrings.xml" ContentType="${CT}.spreadsheetml.sharedStrings+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

const coreXml = `${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Club budget 2026</dc:title><dc:creator>NinoxDocumentViewer demo samples</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created></cp:coreProperties>`;

async function main(): Promise<void> {
  const zip = new JSZip();
  const files: Record<string, string> = {
    "[Content_Types].xml": contentTypesXml,
    "_rels/.rels": relationships([
      ["rId1", `${REL}/officeDocument`, "xl/workbook.xml"],
      [
        "rId2",
        "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
        "docProps/core.xml",
      ],
    ]),
    "docProps/core.xml": coreXml,
    "xl/workbook.xml": workbookXml,
    "xl/_rels/workbook.xml.rels": relationships([
      ["rId1", `${REL}/worksheet`, "worksheets/sheet1.xml"],
      ["rId2", `${REL}/worksheet`, "worksheets/sheet2.xml"],
      ["rId3", `${REL}/worksheet`, "worksheets/sheet3.xml"],
      ["rId4", `${REL}/theme`, "theme/theme1.xml"],
      ["rId5", `${REL}/styles`, "styles.xml"],
      ["rId6", `${REL}/sharedStrings`, "sharedStrings.xml"],
    ]),
    "xl/worksheets/sheet1.xml": summaryXml,
    "xl/worksheets/sheet2.xml": logXml,
    "xl/worksheets/sheet3.xml": hiddenXml,
    "xl/theme/theme1.xml": themeXml,
    "xl/styles.xml": stylesXml,
    "xl/sharedStrings.xml": sharedStringsXml(),
  };
  for (const [path, content] of Object.entries(files)) {
    zip.file(path, content, { date: FIXED_DATE, createFolders: false });
  }
  const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, bytes);
  console.warn(`Wrote ${OUTPUT} (${bytes.length} bytes)`);
}

await main();
