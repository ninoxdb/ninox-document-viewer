import { describe, expect, it } from "vitest";
import {
  loadSampleDocx,
  makeMinimalDocx,
  makeOleHeader,
  makeZip,
} from "../../../tests/fixtures/docx/factories";
import { classifyDocx, isDocx } from "./detect";

/** Overwrites the end-of-central-directory signature so the central directory cannot be found. */
function withoutCentralDirectory(zip: Uint8Array): Uint8Array {
  const copy = zip.slice();
  for (let offset = copy.length - 22; offset >= 0; offset--) {
    if (copy[offset] === 0x50 && copy[offset + 1] === 0x4b && copy[offset + 2] === 0x05) {
      copy[offset] = 0;
      return copy;
    }
  }
  throw new Error("no end of central directory");
}

/** Points the central directory offset past the end of the file. */
function withBrokenCentralDirectoryOffset(zip: Uint8Array): Uint8Array {
  const copy = zip.slice();
  const view = new DataView(copy.buffer);
  for (let offset = copy.length - 22; offset >= 0; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      view.setUint32(offset + 16, copy.length + 100, true);
      return copy;
    }
  }
  throw new Error("no end of central directory");
}

describe("classifyDocx", () => {
  it("recognises the sample document as docx", () => {
    expect(classifyDocx(loadSampleDocx())).toBe("docx");
  });

  it("accepts an ArrayBuffer", async () => {
    const bytes = await makeMinimalDocx();

    expect(classifyDocx(bytes.slice().buffer)).toBe("docx");
  });

  it("recognises a byte view that does not start at offset 0", async () => {
    const bytes = await makeMinimalDocx();
    const padded = new Uint8Array(bytes.length + 7);
    padded.set(bytes, 7);

    expect(classifyDocx(padded.subarray(7))).toBe("docx");
  });

  it("returns zip for an archive without word/document.xml", async () => {
    const bytes = await makeZip({ "xl/workbook.xml": "<workbook/>", "word/other.xml": "<x/>" });

    expect(classifyDocx(bytes)).toBe("zip");
  });

  it("does not match entries whose name only starts like the document part", async () => {
    const bytes = await makeZip({ "word/document.xml.bak": "<x/>" });

    expect(classifyDocx(bytes)).toBe("zip");
  });

  it("returns ole for compound files", () => {
    expect(classifyDocx(makeOleHeader())).toBe("ole");
  });

  it("returns unknown for empty, short and non-zip input", () => {
    expect(classifyDocx(new Uint8Array())).toBe("unknown");
    expect(classifyDocx(new Uint8Array([0x50, 0x4b, 0x03]))).toBe("unknown");
    expect(classifyDocx(new TextEncoder().encode("%PDF-1.7 not a zip"))).toBe("unknown");
  });

  it("falls back to local headers when the central directory is missing", async () => {
    const docx = withoutCentralDirectory(await makeMinimalDocx());
    const other = withoutCentralDirectory(await makeZip({ "a.txt": "x" }));

    expect(classifyDocx(docx)).toBe("docx");
    expect(classifyDocx(other)).toBe("zip");
  });

  it("falls back to local headers when the central directory offset is invalid", async () => {
    const docx = withBrokenCentralDirectoryOffset(await makeMinimalDocx());

    expect(classifyDocx(docx)).toBe("docx");
  });

  it("handles a truncated archive", async () => {
    const bytes = await makeMinimalDocx();

    expect(classifyDocx(bytes.subarray(0, 40))).toBe("zip");
  });
});

describe("isDocx", () => {
  it("returns true for a docx", () => {
    expect(isDocx(loadSampleDocx())).toBe(true);
  });

  it("returns false for other zips, OLE files and random bytes", async () => {
    expect(isDocx(await makeZip({ "a.txt": "x" }))).toBe(false);
    expect(isDocx(makeOleHeader())).toBe(false);
    expect(isDocx(new Uint8Array([1, 2, 3, 4, 5]))).toBe(false);
  });
});
