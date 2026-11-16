import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { makeZip } from "../../../tests/fixtures/docx/factories";
import { XlsxRenderError } from "./errors";
import { readXlsxPackage } from "./package";

function codeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof XlsxRenderError ? error.code : "other";
  }
}

describe("readXlsxPackage", () => {
  it("returns the XML and relationship parts as text", async () => {
    const zip = await makeZip({
      "xl/workbook.xml": "<workbook/>",
      "xl/_rels/workbook.xml.rels": "<Relationships/>",
    });

    const parts = readXlsxPackage(zip);

    expect(parts.get("xl/workbook.xml")).toBe("<workbook/>");
    expect(parts.get("xl/_rels/workbook.xml.rels")).toBe("<Relationships/>");
  });

  it("skips pictures and other binary parts", async () => {
    const zip = await makeZip({ "xl/workbook.xml": "<w/>", "xl/media/image1.png": "png" });

    expect([...readXlsxPackage(zip).keys()]).toEqual(["xl/workbook.xml"]);
  });

  it("strips a leading slash from entry names", () => {
    const zip = zipSync({ "/xl/workbook.xml": new TextEncoder().encode("<w/>") });

    expect(readXlsxPackage(zip).has("xl/workbook.xml")).toBe(true);
  });

  it("rejects a part larger than the per-part limit", async () => {
    const zip = await makeZip({ "xl/workbook.xml": "x".repeat(100) });

    expect(codeOf(() => readXlsxPackage(zip, { maxPartBytes: 50, maxTotalBytes: 1000 }))).toBe(
      "too-large",
    );
  });

  it("rejects parts that together exceed the total limit", async () => {
    const zip = await makeZip({ "a.xml": "x".repeat(60), "b.xml": "y".repeat(60) });

    expect(codeOf(() => readXlsxPackage(zip, { maxPartBytes: 100, maxTotalBytes: 100 }))).toBe(
      "too-large",
    );
  });

  it("checks the real size when the declared size understates it", () => {
    const zip = zipSync({ "a.xml": new Uint8Array(200) }, { level: 0 });
    // Patch the declared uncompressed size in the central directory to 10 bytes.
    const view = new DataView(zip.buffer);
    for (let offset = zip.length - 22; offset >= 0; offset--) {
      if (view.getUint32(offset, true) === 0x02014b50) {
        view.setUint32(offset + 24, 10, true);
        break;
      }
    }

    expect(codeOf(() => readXlsxPackage(zip, { maxPartBytes: 100, maxTotalBytes: 1000 }))).toBe(
      "too-large",
    );
  });

  it("reports a damaged archive as corrupt", () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);

    expect(codeOf(() => readXlsxPackage(bytes))).toBe("corrupt");
  });
});
