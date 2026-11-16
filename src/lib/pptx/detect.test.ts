import { describe, expect, it } from "vitest";
import { makeMinimalDocx, makeOleHeader, makeZip } from "../../../tests/fixtures/docx/factories";
import { loadSamplePptx } from "../../../tests/fixtures/pptx/factories";
import { assertPptx, classifyPptx, isPptx } from "./detect";
import { PptxRenderError } from "./errors";

function codeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof PptxRenderError ? error.code : "other";
  }
}

describe("classifyPptx", () => {
  it("recognises the sample presentation as pptx", () => {
    expect(classifyPptx(loadSamplePptx())).toBe("pptx");
  });

  it("returns zip for a Word document", async () => {
    expect(classifyPptx(await makeMinimalDocx())).toBe("zip");
  });

  it("returns ole for compound files and unknown for other bytes", () => {
    expect(classifyPptx(makeOleHeader())).toBe("ole");
    expect(classifyPptx(new Uint8Array([1, 2, 3, 4, 5]))).toBe("unknown");
  });
});

describe("isPptx", () => {
  it("returns true only for a pptx", async () => {
    expect(isPptx(loadSamplePptx())).toBe(true);
    expect(isPptx(await makeZip({ "a.txt": "x" }))).toBe(false);
    expect(isPptx(makeOleHeader())).toBe(false);
  });
});

describe("assertPptx", () => {
  it("accepts a pptx", () => {
    expect(codeOf(() => assertPptx(loadSamplePptx()))).toBeNull();
  });

  it("rejects encrypted or legacy files", () => {
    expect(codeOf(() => assertPptx(makeOleHeader()))).toBe("encrypted-or-legacy");
  });

  it("rejects other archives and arbitrary bytes", async () => {
    const zip = await makeZip({ "a.txt": "x" });

    expect(codeOf(() => assertPptx(zip))).toBe("not-pptx");
    expect(codeOf(() => assertPptx(new Uint8Array([1, 2, 3, 4])))).toBe("not-pptx");
  });

  it("rejects a Word document", async () => {
    const docx = await makeMinimalDocx();

    expect(codeOf(() => assertPptx(docx))).toBe("not-pptx");
  });
});
