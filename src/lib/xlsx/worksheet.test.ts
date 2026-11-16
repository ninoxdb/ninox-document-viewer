import { describe, expect, it } from "vitest";
import {
  sharedStringsXml,
  sheetDataXml,
  worksheetXml,
} from "../../../tests/fixtures/xlsx/factories";
import { XlsxRenderError } from "./errors";
import { parseSharedStrings, parseWorksheet, type WorksheetContext } from "./worksheet";

const context: WorksheetContext = { sharedStrings: ["Shared zero", "Shared one"], date1904: false };

function values(content: string, ctx = context) {
  return parseWorksheet(worksheetXml(content), ctx).cells.map((c) => c.value);
}

describe("parseSharedStrings", () => {
  it("reads plain and rich text items", () => {
    const xml = sharedStringsXml([
      "<si><t>Plain</t></si>",
      "<si><r><t>Ri</t></r><r><t>ch</t></r></si>",
    ]);

    expect(parseSharedStrings(xml)).toEqual(["Plain", "Rich"]);
  });

  it("returns an empty list without a part", () => {
    expect(parseSharedStrings(null)).toEqual([]);
  });

  it("throws corrupt for malformed XML", () => {
    expect(() => parseSharedStrings("<sst>")).toThrow(XlsxRenderError);
  });
});

describe("parseWorksheet: cells", () => {
  it("reads every value type", () => {
    const data = sheetDataXml({
      1: [
        ["A1", "<v>1.5</v>"],
        ["B1", "<v>1</v>", ' t="s"'],
        ["C1", "<f>A1</f><v>Result</v>", ' t="str"'],
        ["D1", "<is><t>Inline</t></is>", ' t="inlineStr"'],
        ["E1", "<v>1</v>", ' t="b"'],
        ["F1", "<v>0</v>", ' t="b"'],
        ["G1", "<v>#N/A</v>", ' t="e"'],
        ["H1", "<v>2026-03-14T12:00:00</v>", ' t="d"'],
        ["I1", "<v>2026-03-14</v>", ' t="d"'],
        ["J1", "<v>not a number</v>", ' t="n"'],
        ["K1", "<v>7</v>", ' t="s"'],
      ],
    });

    expect(values(data)).toEqual([
      { kind: "number", value: 1.5 },
      { kind: "text", value: "Shared one" },
      { kind: "text", value: "Result" },
      { kind: "text", value: "Inline" },
      { kind: "boolean", value: true },
      { kind: "boolean", value: false },
      { kind: "error", value: "#N/A" },
      { kind: "number", value: 46095.5 },
      { kind: "number", value: 46095 },
      { kind: "text", value: "not a number" },
      { kind: "text", value: "" },
    ]);
  });

  it("converts ISO dates with a time zone and in the 1904 system", () => {
    const data = sheetDataXml({ 1: [["A1", "<v>1904-01-02T00:00:00Z</v>", ' t="d"']] });

    expect(values(data, { ...context, date1904: true })).toEqual([{ kind: "number", value: 1 }]);
  });

  it("treats cells without a value as formatting only", () => {
    const data = sheetDataXml({
      1: [
        ["A1", "", ' s="3"'],
        ["B1", "<v> </v>"],
        ["C1", "", ' t="s"'],
        ["D1", "", ' t="str"'],
        ["E1", "", ' t="b"'],
        ["F1", "", ' t="e"'],
        ["G1", "", ' t="inlineStr"'],
        ["H1", "<v>garbage</v>", ' t="d"'],
        ["I1", "", ' t="d"'],
      ],
    });

    const cells = parseWorksheet(worksheetXml(data), context).cells;

    expect(cells.map((c) => c.value)).toEqual(Array(9).fill(null));
    expect(cells[0].styleIndex).toBe(3);
  });

  it("numbers rows and cells without references sequentially", () => {
    const data =
      '<sheetData><row><c><v>1</v></c><c><v>2</v></c></row><row r="5"><c r="C5"><v>3</v></c><c><v>4</v></c></row><row><c><v>5</v></c></row></sheetData>';

    const cells = parseWorksheet(worksheetXml(data), context).cells;

    expect(cells.map((c) => [c.row, c.col])).toEqual([
      [0, 0],
      [0, 1],
      [4, 2],
      [4, 3],
      [5, 0],
    ]);
  });

  it("skips rows and columns outside the sheet", () => {
    const data =
      '<sheetData><row r="0"><c><v>1</v></c></row><row r="2"><c r="XFD2"><v>1</v></c><c><v>2</v></c></row></sheetData>';

    const cells = parseWorksheet(worksheetXml(data), context).cells;

    expect(cells.map((c) => c.col)).toEqual([16_383]);
  });
});

describe("parseWorksheet: dimensions", () => {
  it("reads columns, rows and defaults", () => {
    const sheet = parseWorksheet(
      worksheetXml(
        '<sheetFormatPr defaultRowHeight="20" defaultColWidth="12" baseColWidth="10"/>' +
          '<cols><col min="1" max="2" width="20"/><col min="3" max="3" hidden="1"/><col min="0" max="0"/><col min="5" max="20000" width="-1"/></cols>' +
          '<sheetData><row r="1" ht="30"/><row r="2" hidden="1"/><row r="3"/><row r="4" ht="-5"/></sheetData>',
      ),
      context,
    );

    expect(sheet.columns).toEqual([
      { first: 0, last: 1, width: 20, hidden: false },
      { first: 2, last: 2, width: null, hidden: true },
      { first: 4, last: 16_383, width: null, hidden: false },
    ]);
    expect([...sheet.rows]).toEqual([
      [0, { heightPt: 30, hidden: false }],
      [1, { heightPt: null, hidden: true }],
      [3, { heightPt: null, hidden: false }],
    ]);
    expect(sheet.defaultRowHeightPt).toBe(20);
    expect(sheet.defaultColumnWidth).toBe(12);
    expect(sheet.baseColumnWidth).toBe(10);
  });

  it("uses Excel's defaults when the sheet declares nothing", () => {
    const sheet = parseWorksheet(worksheetXml("<sheetData/>"), context);

    expect(sheet.defaultRowHeightPt).toBe(15);
    expect(sheet.defaultColumnWidth).toBeNull();
    expect(sheet.baseColumnWidth).toBe(8);
    expect(sheet.showGridLines).toBe(true);
    expect(sheet.merges).toEqual([]);
  });

  it("reads merges and gridline visibility", () => {
    const sheet = parseWorksheet(
      worksheetXml(
        '<sheetViews><sheetView showGridLines="0"/></sheetViews><sheetData/>' +
          '<mergeCells><mergeCell ref="A1:C2"/><mergeCell ref="bad"/><mergeCell/></mergeCells>',
      ),
      context,
    );

    expect(sheet.showGridLines).toBe(false);
    expect(sheet.merges).toEqual([{ top: 0, left: 0, bottom: 1, right: 2 }]);
  });
});

describe("parseWorksheet: print settings", () => {
  it("returns defaults without page setup", () => {
    const { print } = parseWorksheet(worksheetXml("<sheetData/>"), context);

    expect(print).toEqual({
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
    });
  });

  it("reads page setup, margins, options and breaks", () => {
    const { print } = parseWorksheet(
      worksheetXml(
        '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetData/>' +
          '<printOptions horizontalCentered="1" verticalCentered="1" gridLines="1"/>' +
          '<pageMargins left="0.5" right="-1" top="1"/>' +
          '<pageSetup paperSize="1" orientation="landscape" scale="80" fitToWidth="2" fitToHeight="0" pageOrder="overThenDown"/>' +
          '<rowBreaks><brk id="20" man="1"/><brk id="10" man="1"/><brk id="0"/><brk/></rowBreaks>' +
          '<colBreaks><brk id="3" man="1"/></colBreaks>',
      ),
      context,
    );

    expect(print).toEqual({
      hasPageSetup: true,
      paperSize: 1,
      orientation: "landscape",
      scale: 80,
      fitToPage: true,
      fitToWidth: 2,
      fitToHeight: 0,
      pageOrder: "overThenDown",
      margins: { left: 36, right: 0, top: 72, bottom: 54 },
      horizontalCentered: true,
      verticalCentered: true,
      gridLines: true,
      rowBreaks: [10, 20],
      colBreaks: [3],
    });
  });

  it("throws corrupt for malformed XML", () => {
    expect(() => parseWorksheet("<worksheet>", context)).toThrow(XlsxRenderError);
  });
});
