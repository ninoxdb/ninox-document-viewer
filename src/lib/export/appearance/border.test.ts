// @vitest-environment node
import { PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { borderStyle } from "./border";

describe("borderStyle", () => {
  it("writes a solid border", async () => {
    const { ctx } = await makeTestContext();
    const bs = borderStyle(ctx, 2, []);
    expect(bs.get(PDFName.of("S"))).toBe(PDFName.of("S"));
    expect(bs.has(PDFName.of("D"))).toBe(false);
  });

  it("writes a dashed border and clamps negative widths", async () => {
    const { ctx } = await makeTestContext();
    const bs = borderStyle(ctx, -1, [3, 1]);
    expect(bs.get(PDFName.of("S"))).toBe(PDFName.of("D"));
    expect(bs.lookup(PDFName.of("D"))?.toString()).toBe("[ 3 1 ]");
    expect(bs.lookup(PDFName.of("W"))?.toString()).toBe("0");
  });

  it("treats an all-zero dash pattern as solid", async () => {
    const { ctx } = await makeTestContext();
    expect(borderStyle(ctx, 1, [0]).get(PDFName.of("S"))).toBe(PDFName.of("S"));
  });
});
