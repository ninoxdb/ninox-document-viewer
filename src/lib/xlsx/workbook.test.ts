import { describe, expect, it } from "vitest";
import { relationshipsXml, workbookXml } from "../../../tests/fixtures/xlsx/factories";
import { MAX_ROW } from "./cellRef";
import { XlsxRenderError } from "./errors";
import { parsePrintAreas, parseRelationships, parseWorkbook, resolvePartPath } from "./workbook";

describe("resolvePartPath", () => {
  it("resolves relative targets against the source part's folder", () => {
    expect(resolvePartPath("xl/workbook.xml", "worksheets/sheet1.xml")).toBe(
      "xl/worksheets/sheet1.xml",
    );
    expect(resolvePartPath("xl/worksheets/sheet1.xml", "../drawings/d1.xml")).toBe(
      "xl/drawings/d1.xml",
    );
    expect(resolvePartPath("xl/workbook.xml", "./styles.xml")).toBe("xl/styles.xml");
  });

  it("resolves absolute targets from the package root", () => {
    expect(resolvePartPath("xl/workbook.xml", "/xl/sharedStrings.xml")).toBe(
      "xl/sharedStrings.xml",
    );
  });
});

describe("parseRelationships", () => {
  it("maps ids to type and resolved path, skipping external and incomplete entries", () => {
    const xml = relationshipsXml([
      ["rId1", "worksheet", "worksheets/sheet1.xml"],
      ["rId2", "hyperlink", "https://example.invalid/", "External"],
      ["", "styles", "styles.xml"],
    ]);

    const relationships = parseRelationships(xml, "xl/workbook.xml");

    expect([...relationships]).toEqual([
      ["rId1", { type: "worksheet", path: "xl/worksheets/sheet1.xml" }],
    ]);
  });

  it("returns an empty map for a missing part", () => {
    expect(parseRelationships(null, "xl/workbook.xml").size).toBe(0);
  });

  it("tolerates a missing type", () => {
    const xml =
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="a" Target="x.xml"/></Relationships>';

    expect(parseRelationships(xml, "xl/workbook.xml").get("a")?.type).toBe("");
  });
});

describe("parsePrintAreas", () => {
  it("parses one or several areas, with quoted sheet names containing commas", () => {
    expect(parsePrintAreas("Sheet1!$A$1:$B$2")).toEqual([{ top: 0, left: 0, bottom: 1, right: 1 }]);
    expect(parsePrintAreas("'Q1, Sales'!$A$1:$A$2,'Q1, Sales'!$C:$D")).toEqual([
      { top: 0, left: 0, bottom: 1, right: 0 },
      { top: 0, left: 2, bottom: MAX_ROW, right: 3 },
    ]);
  });

  it("skips invalid areas", () => {
    expect(parsePrintAreas("Sheet1!#REF!")).toEqual([]);
  });
});

describe("parseWorkbook", () => {
  const relationships = relationshipsXml([
    ["rId1", "worksheet", "worksheets/sheet1.xml"],
    ["rId2", "worksheet", "worksheets/sheet2.xml"],
    ["rId3", "chartsheet", "chartsheets/sheet1.xml"],
    ["rId4", "worksheet", "worksheets/sheet4.xml"],
    ["rS", "styles", "styles.xml"],
    ["rT", "theme", "theme/theme1.xml"],
    ["rSS", "sharedStrings", "sharedStrings.xml"],
  ]);

  it("lists worksheets with visibility and print areas, skipping other sheet types", () => {
    const xml = workbookXml(
      [
        { name: "One" },
        { name: "Two", state: "hidden" },
        { name: "Chart" },
        { name: "Four", state: "veryHidden" },
      ],
      '<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">One!$A$1:$C$3</definedName>' +
        '<definedName name="_xlnm.Print_Titles" localSheetId="0">One!$1:$1</definedName>' +
        '<definedName name="_xlnm.Print_Area">One!$A$1</definedName></definedNames>',
    );

    const workbook = parseWorkbook(xml, relationships);

    expect(workbook.sheets).toEqual([
      {
        name: "One",
        path: "xl/worksheets/sheet1.xml",
        hidden: false,
        printAreas: [{ top: 0, left: 0, bottom: 2, right: 2 }],
      },
      { name: "Two", path: "xl/worksheets/sheet2.xml", hidden: true, printAreas: [] },
      { name: "Four", path: "xl/worksheets/sheet4.xml", hidden: true, printAreas: [] },
    ]);
    expect(workbook.stylesPath).toBe("xl/styles.xml");
    expect(workbook.themePath).toBe("xl/theme/theme1.xml");
    expect(workbook.sharedStringsPath).toBe("xl/sharedStrings.xml");
    expect(workbook.date1904).toBe(false);
  });

  it("reads the 1904 date system and tolerates missing parts", () => {
    const xml = workbookXml([{ name: "One" }], "", '<workbookPr date1904="1"/>');

    const workbook = parseWorkbook(xml, relationshipsXml([["rId1", "worksheet", "s.xml"]]));

    expect(workbook.date1904).toBe(true);
    expect(workbook.stylesPath).toBeNull();
    expect(workbook.sharedStringsPath).toBeNull();
  });

  it("names a sheet without a name and skips sheets without a relationship", () => {
    const xml =
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      '<sheet r:id="rId1"/><sheet name="Lost" r:id="rId9"/><sheet name="NoId"/></sheets></workbook>';

    const workbook = parseWorkbook(xml, relationships);

    expect(workbook.sheets.map((s) => s.name)).toEqual(["Sheet1"]);
  });

  it("throws corrupt when there are no sheets", () => {
    expect(() => parseWorkbook("<workbook><sheets/></workbook>", null)).toThrow(XlsxRenderError);
  });
});
