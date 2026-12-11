/**
 * Writes `tests/fixtures/documents/sample.xlsx`, a synthetic workbook used by the XLSX viewer
 * tests: a formatted summary sheet (merged title, number, currency, percent, date and red
 * negative formats, borders, fills, wrapped and overflowing text, booleans, errors, an inline
 * string, a print area, landscape page setup), a 120-row log sheet that spans several pages with
 * printed gridlines, and a hidden sheet. All content is fictional and generated here, so the
 * fixture can be rebuilt byte-for-byte.
 *
 * Run from the repo root: `node scripts/make-xlsx-fixture.ts` (Node 24 strips the types).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import JSZip from "jszip";

const OUTPUT = resolve(import.meta.dirname, "../tests/fixtures/documents/sample.xlsx");
// Fixed timestamp so regenerating the fixture produces identical bytes.
const FIXED_DATE = new Date("2026-01-01T00:00:00Z");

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

const regions: [string, number, number, number, number, number][] = [
  // region, units, revenue, share, updated (day of March 2026), change
  ["North", 1250, 18750.5, 0.25, 14, 120],
  ["East", 980, 14210.75, 0.196, 15, -45],
  ["South", 1505, 22575, 0.301, 16, 310],
  ["West", 1265, 18975.25, 0.253, 17, -12],
];

const summaryRows = [
  rowXml(1, [{ value: "Quarterly Widget Sales", style: S.title }, ...Array<Cell>(5).fill({ style: S.title })], 24),
  rowXml(
    3,
    ["Region", "Units", "Revenue", "Share", "Updated", "Change"].map((value) => ({
      value,
      style: S.header,
    })),
  ),
  ...regions.map(([name, units, revenue, share, day, change], i) =>
    rowXml(4 + i, [
      { value: name },
      { value: units, style: S.integer },
      { value: revenue, style: S.currency },
      { value: share, style: S.percent },
      { value: serial(2026, 3, day), style: S.date },
      { value: change, style: S.change },
    ]),
  ),
  rowXml(8, [
    { value: "Total", style: S.totalLabel },
    { value: 5000, style: S.totalInteger, formula: "SUM(B4:B7)" },
    { value: 74511.5, style: S.totalCurrency, formula: "SUM(C4:C7)" },
    { value: 1, style: S.percent, formula: "SUM(D4:D7)" },
    null,
    { value: 373, style: S.change, formula: "SUM(F4:F7)" },
  ]),
  rowXml(10, [{ value: "These figures are fictional.\nThey exist only to test the viewer.", style: S.wrapped }, ...Array<Cell>(5).fill({ style: S.wrapped })], 30),
  rowXml(11, Array<Cell>(6).fill({ style: S.wrapped }), 30),
  rowXml(13, [{ value: "This note is longer than its column and spills into the empty cells to its right." }]),
  rowXml(15, [{ value: "Audited" }, { value: { bool: true } }]),
  rowXml(16, [{ value: "Check" }, { value: { error: "#DIV/0!" }, formula: "1/0" }]),
  rowXml(17, [{ value: "Inline" }, { value: { inline: "Inline string text" } }]),
]; // prettier-ignore

const summaryXml = `${XML_HEADER}<worksheet ${NS_MAIN} ${NS_R}>
<dimension ref="A1:F17"/>
<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>
<col min="1" max="1" width="18.7109375" customWidth="1"/>
<col min="2" max="2" width="10.7109375" customWidth="1"/>
<col min="3" max="3" width="14.7109375" customWidth="1"/>
<col min="4" max="4" width="9.140625" customWidth="1"/>
<col min="5" max="5" width="12.7109375" customWidth="1"/>
<col min="6" max="6" width="10.7109375" customWidth="1"/>
</cols>
<sheetData>${summaryRows.join("")}</sheetData>
<mergeCells count="2"><mergeCell ref="A1:F1"/><mergeCell ref="A10:F11"/></mergeCells>
<printOptions horizontalCentered="1"/>
<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape"/>
</worksheet>`;

const LOG_ROWS = 120;
const logRows = [
  rowXml(
    1,
    ["Date", "Item", "Qty", "Amount"].map((value) => ({ value, style: S.header })),
  ),
  ...Array.from({ length: LOG_ROWS }, (_, i) => {
    const quantity = (((i + 1) * 7) % 50) + 1;
    return rowXml(i + 2, [
      { value: serial(2026, 1, 1) + i, style: S.shortDate },
      { value: `Widget batch ${i + 1}` },
      { value: quantity, style: S.integer },
      { value: quantity * 12.5, style: S.currency },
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
<sheetData>${rowXml(1, [{ value: "Archived synthetic note on a hidden sheet" }])}</sheetData>
</worksheet>`;

const workbookXml = `${XML_HEADER}<workbook ${NS_MAIN} ${NS_R}>
<workbookPr defaultThemeVersion="166925"/>
<bookViews><workbookView activeTab="0"/></bookViews>
<sheets>
<sheet name="Summary" sheetId="1" r:id="rId1"/>
<sheet name="Monthly Log" sheetId="2" r:id="rId2"/>
<sheet name="Archive" sheetId="3" state="hidden" r:id="rId3"/>
</sheets>
<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Summary!$A$1:$F$17</definedName></definedNames>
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

const coreXml = `${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Synthetic XLSX fixture</dc:title><dc:creator>NinoxDocumentViewer fixture script</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created></cp:coreProperties>`;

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
