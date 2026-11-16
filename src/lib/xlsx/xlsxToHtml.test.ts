import { describe, expect, it } from "vitest";
import { makeOleHeader, makeZip } from "../../../tests/fixtures/docx/factories";
import {
  loadSampleXlsx,
  makeWorkbook,
  sharedStringsXml,
  sheetDataXml,
  stylesXml,
  worksheetXml,
} from "../../../tests/fixtures/xlsx/factories";
import { XlsxRenderError } from "./errors";
import { xlsxToHtml } from "./xlsxToHtml";

function codeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof XlsxRenderError ? error.code : "other";
  }
}

const allHtml = (bytes: Uint8Array, locale: "en-US" | "de-DE" = "en-US") =>
  xlsxToHtml(bytes, { locale })
    .pages.map((p) => p.html)
    .join("");

describe("xlsxToHtml: sample workbook", () => {
  it("shows the visible sheets in tab order with their first pages", () => {
    const result = xlsxToHtml(loadSampleXlsx(), { locale: "en-US" });

    expect(result.sheets).toEqual([
      { name: "Summary", firstPage: 0 },
      { name: "Monthly Log", firstPage: 1 },
    ]);
    expect(result.pages.map((p) => [p.widthPt, p.heightPt])).toEqual([
      [841.89, 595.28],
      [595.28, 841.89],
      [595.28, 841.89],
      [595.28, 841.89],
    ]);
  });

  it("formats values with the workbook's number formats", () => {
    const html = allHtml(loadSampleXlsx());

    for (const text of ["1,250", "18,750.50 €", "25.0%", "2026-03-14", "-45", "TRUE", "#DIV/0!"]) {
      expect(html).toContain(`>${text}<`);
    }
    expect(html).toContain(">Inline string text<");
    expect(html).toContain(">1/1/2026<");
    expect(html).toContain(">Widget batch 120<");
  });

  it("formats values for German readers", () => {
    const html = allHtml(loadSampleXlsx(), "de-DE");

    for (const text of ["1.250", "18.750,50 €", "25,0%", "WAHR", "01.01.2026"]) {
      expect(html).toContain(`>${text}<`);
    }
  });

  it("leaves out hidden sheets", () => {
    expect(allHtml(loadSampleXlsx())).not.toContain("Archived synthetic note");
  });
});

describe("xlsxToHtml: minimal workbooks", () => {
  it("renders a workbook without styles, theme or shared strings", async () => {
    const bytes = await makeWorkbook({
      sheets: [{ name: "Only", xml: worksheetXml(sheetDataXml({ 1: [["A1", "<v>42</v>"]] })) }],
    });

    const result = xlsxToHtml(bytes, { locale: "en-US" });

    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].html).toContain(">42<");
  });

  it("uses shared strings and styles when present", async () => {
    const bytes = await makeWorkbook({
      sheets: [
        {
          name: "S",
          xml: worksheetXml(
            sheetDataXml({
              1: [
                ["A1", "<v>0</v>", ' t="s"'],
                ["B1", "<v>0.5</v>", ' s="1"'],
              ],
            }),
          ),
        },
      ],
      sharedStrings: sharedStringsXml(["<si><t>Shared</t></si>"]),
      styles: stylesXml('<cellXfs><xf/><xf numFmtId="9"/></cellXfs>'),
    });

    const html = allHtml(bytes);

    expect(html).toContain(">Shared<");
    expect(html).toContain(">50%<");
  });

  it("accepts an ArrayBuffer", async () => {
    const bytes = await makeWorkbook({
      sheets: [{ name: "A", xml: worksheetXml("<sheetData/>") }],
    });

    expect(xlsxToHtml(bytes.slice().buffer, { locale: "en-US" }).pages).toHaveLength(1);
  });

  it("applies the cell limit", async () => {
    const bytes = await makeWorkbook({
      sheets: [
        {
          name: "A",
          xml: worksheetXml(sheetDataXml({ 1: [["A1", "<v>1</v>"]], 3: [["C3", "<v>1</v>"]] })),
        },
      ],
    });

    expect(codeOf(() => xlsxToHtml(bytes, { locale: "en-US", maxCells: 8 }))).toBe("too-large");
  });
});

describe("xlsxToHtml: errors", () => {
  it("rejects encrypted, legacy and non-workbook files", async () => {
    expect(codeOf(() => xlsxToHtml(makeOleHeader(), { locale: "en-US" }))).toBe(
      "encrypted-or-legacy",
    );
    const zip = await makeZip({ "a.xml": "<a/>" });

    expect(codeOf(() => xlsxToHtml(zip, { locale: "en-US" }))).toBe("not-xlsx");
  });

  it("reports a missing worksheet part as corrupt", async () => {
    const bytes = await makeZip({
      "xl/workbook.xml":
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/missing.xml"/></Relationships>',
    });

    expect(codeOf(() => xlsxToHtml(bytes, { locale: "en-US" }))).toBe("corrupt");
  });

  it("reports a workbook without visible sheets as corrupt", async () => {
    const bytes = await makeWorkbook({
      sheets: [{ name: "A", xml: worksheetXml("<sheetData/>"), state: "hidden" }],
    });

    expect(codeOf(() => xlsxToHtml(bytes, { locale: "en-US" }))).toBe("corrupt");
  });

  it("reports malformed XML as corrupt", async () => {
    const bytes = await makeWorkbook({ sheets: [{ name: "A", xml: "<worksheet>" }] });

    expect(codeOf(() => xlsxToHtml(bytes, { locale: "en-US" }))).toBe("corrupt");
  });
});
