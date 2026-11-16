import { describe, expect, it } from "vitest";
import { makeMinimalDocx, makeOleHeader, makeZip } from "../../../tests/fixtures/docx/factories";
import { loadSampleXlsx } from "../../../tests/fixtures/xlsx/factories";
import { assertXlsx, classifyXlsx, isXlsx } from "./detect";
import { XlsxRenderError } from "./errors";

function codeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof XlsxRenderError ? error.code : "other";
  }
}

describe("classifyXlsx", () => {
  it("recognises the sample workbook as xlsx", () => {
    expect(classifyXlsx(loadSampleXlsx())).toBe("xlsx");
  });

  it("returns zip for a Word document", async () => {
    expect(classifyXlsx(await makeMinimalDocx())).toBe("zip");
  });

  it("returns ole for compound files and unknown for other bytes", () => {
    expect(classifyXlsx(makeOleHeader())).toBe("ole");
    expect(classifyXlsx(new Uint8Array([1, 2, 3, 4, 5]))).toBe("unknown");
  });
});

describe("isXlsx", () => {
  it("returns true only for an xlsx", async () => {
    expect(isXlsx(loadSampleXlsx())).toBe(true);
    expect(isXlsx(await makeZip({ "xl/workbook.bin": "binary workbook" }))).toBe(false);
    expect(isXlsx(makeOleHeader())).toBe(false);
  });
});

describe("assertXlsx", () => {
  it("accepts an xlsx", () => {
    expect(codeOf(() => assertXlsx(loadSampleXlsx()))).toBeNull();
  });

  it("rejects encrypted or legacy files", () => {
    expect(codeOf(() => assertXlsx(makeOleHeader()))).toBe("encrypted-or-legacy");
  });

  it("rejects other archives and arbitrary bytes", async () => {
    expect(codeOf(() => assertXlsx(new Uint8Array([1, 2, 3, 4])))).toBe("not-xlsx");
    expect(codeOf(() => assertXlsx(new Uint8Array(0)))).toBe("not-xlsx");
    const docx = await makeMinimalDocx();

    expect(codeOf(() => assertXlsx(docx))).toBe("not-xlsx");
  });
});
