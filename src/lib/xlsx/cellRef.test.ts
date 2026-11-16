import { describe, expect, it } from "vitest";
import { MAX_COLUMN, MAX_ROW, parseCellAddress, parseCellRange } from "./cellRef";

describe("parseCellAddress", () => {
  it("parses relative and absolute references", () => {
    expect(parseCellAddress("A1")).toEqual({ row: 0, col: 0 });
    expect(parseCellAddress("$C$2")).toEqual({ row: 1, col: 2 });
    expect(parseCellAddress("ab12")).toEqual({ row: 11, col: 27 });
  });

  it("accepts the last cell of a sheet", () => {
    expect(parseCellAddress("XFD1048576")).toEqual({ row: MAX_ROW, col: MAX_COLUMN });
  });

  it("rejects references outside the sheet or incomplete ones", () => {
    expect(parseCellAddress("XFE1")).toBeNull();
    expect(parseCellAddress("A0")).toBeNull();
    expect(parseCellAddress("A1048577")).toBeNull();
    expect(parseCellAddress("A")).toBeNull();
    expect(parseCellAddress("12")).toBeNull();
    expect(parseCellAddress("")).toBeNull();
    expect(parseCellAddress("A1B")).toBeNull();
  });
});

describe("parseCellRange", () => {
  it("parses a block and normalises reversed corners", () => {
    expect(parseCellRange("A1:C3")).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
    expect(parseCellRange("$C$3:$A$1")).toEqual({ top: 0, left: 0, bottom: 2, right: 2 });
  });

  it("treats a single cell as a one-cell range", () => {
    expect(parseCellRange("B2")).toEqual({ top: 1, left: 1, bottom: 1, right: 1 });
  });

  it("expands whole columns and whole rows", () => {
    expect(parseCellRange("$A:$C")).toEqual({ top: 0, left: 0, bottom: MAX_ROW, right: 2 });
    expect(parseCellRange("2:5")).toEqual({ top: 1, left: 0, bottom: 4, right: MAX_COLUMN });
  });

  it("rejects mixed, empty and malformed references", () => {
    expect(parseCellRange("A1:C")).toBeNull();
    expect(parseCellRange("A:3")).toBeNull();
    expect(parseCellRange("A1:B2:C3")).toBeNull();
    expect(parseCellRange("")).toBeNull();
    expect(parseCellRange("A1:#REF!")).toBeNull();
    expect(parseCellRange("0:3")).toBeNull();
    expect(parseCellRange("A1:A1048577")).toBeNull();
    expect(parseCellRange("A1:XFE1")).toBeNull();
    expect(parseCellRange("BAD")).toBeNull();
    expect(parseCellRange("3")).toBeNull();
  });
});
