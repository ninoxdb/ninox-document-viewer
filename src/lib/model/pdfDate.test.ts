import { describe, expect, it } from "vitest";
import { formatPdfDate, parsePdfDate } from "./pdfDate";

describe("parsePdfDate", () => {
  it("converts a date with positive offset to UTC", () => {
    expect(parsePdfDate("D:20261018173216+02'00'")).toBe("2026-10-18T15:32:16.000Z");
  });

  it("converts a date with negative offset and minutes to UTC", () => {
    expect(parsePdfDate("D:20260101000000-05'30'")).toBe("2026-01-01T05:30:00.000Z");
  });

  it("reads the Z designator as UTC", () => {
    expect(parsePdfDate("D:20260115100000Z")).toBe("2026-01-15T10:00:00.000Z");
    expect(parsePdfDate("D:20260115100000Z00'00'")).toBe("2026-01-15T10:00:00.000Z");
  });

  it("accepts offsets without trailing apostrophe and without minutes", () => {
    expect(parsePdfDate("D:20260115100000+01'00")).toBe("2026-01-15T09:00:00.000Z");
    expect(parsePdfDate("D:20260115100000+01")).toBe("2026-01-15T09:00:00.000Z");
  });

  it("fills missing parts of a partial date with the start of the period", () => {
    expect(parsePdfDate("D:2026")).toBe("2026-01-01T00:00:00.000Z");
    expect(parsePdfDate("D:202603")).toBe("2026-03-01T00:00:00.000Z");
    expect(parsePdfDate("D:2026031512")).toBe("2026-03-15T12:00:00.000Z");
  });

  it("treats a date without time zone as UTC", () => {
    expect(parsePdfDate("D:20260315120000")).toBe("2026-03-15T12:00:00.000Z");
  });

  it("accepts a date without the D: prefix and surrounding spaces", () => {
    expect(parsePdfDate(" 20260315120000Z ")).toBe("2026-03-15T12:00:00.000Z");
  });

  it("returns null for missing input", () => {
    expect(parsePdfDate(undefined)).toBeNull();
    expect(parsePdfDate(null)).toBeNull();
    expect(parsePdfDate("")).toBeNull();
  });

  it("returns null for text that is not a PDF date", () => {
    expect(parsePdfDate("yesterday")).toBeNull();
    expect(parsePdfDate("D:20")).toBeNull();
  });

  it("returns null for out-of-range parts", () => {
    expect(parsePdfDate("D:20261301")).toBeNull();
    expect(parsePdfDate("D:2026010125")).toBeNull();
    expect(parsePdfDate("D:20260101000000+25'00'")).toBeNull();
  });

  it("returns null for a day that does not exist in the month", () => {
    expect(parsePdfDate("D:20260231")).toBeNull();
  });
});

describe("formatPdfDate", () => {
  it("writes UTC timestamps with the Z designator", () => {
    expect(formatPdfDate("2026-10-18T15:32:16.000Z")).toBe("D:20261018153216Z");
  });

  it("keeps the wall-clock time and offset of an ISO string with offset", () => {
    expect(formatPdfDate("2026-10-18T17:32:16+02:00")).toBe("D:20261018173216+02'00'");
    expect(formatPdfDate("2026-01-01T00:00:00-05:30")).toBe("D:20260101000000-05'30'");
  });

  it("drops sub-second precision", () => {
    expect(formatPdfDate("2026-10-18T15:32:16.999Z")).toBe("D:20261018153216Z");
  });

  it("treats a date-only ISO string as UTC midnight", () => {
    expect(formatPdfDate("2026-03-15")).toBe("D:20260315000000Z");
  });

  it("returns an empty string for invalid input", () => {
    expect(formatPdfDate("")).toBe("");
    expect(formatPdfDate("not a date")).toBe("");
  });

  it("round-trips through parsePdfDate", () => {
    const iso = "2026-07-04T08:09:10.000Z";
    expect(parsePdfDate(formatPdfDate(iso))).toBe(iso);
  });
});
