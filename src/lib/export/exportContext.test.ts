// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../tests/fixtures/export/context";
import { indexPages, outputIndexOf, pdfaPartOf } from "./exportContext";

describe("pdfaPartOf", () => {
  it("maps PDF/A versions to their part", () => {
    expect(pdfaPartOf("PDF/A-1b")).toBe(1);
    expect(pdfaPartOf("PDF/A-2b")).toBe(2);
    expect(pdfaPartOf("PDF/A-3b")).toBe(3);
    expect(pdfaPartOf("1.7")).toBeUndefined();
  });
});

describe("indexPages", () => {
  it("keeps the first occurrence of each model page", async () => {
    const { ctx } = await makeTestContext();
    const [first] = ctx.outputPages;
    const again = { ...first };
    expect(indexPages([first, again]).get(first.model.id)).toBe(first);
  });
});

describe("outputIndexOf", () => {
  it("returns the position in the output", async () => {
    const { ctx } = await makeTestContext();
    expect(outputIndexOf(ctx, ctx.outputPages[0])).toBe(0);
  });
});
