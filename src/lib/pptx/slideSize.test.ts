import { describe, expect, it } from "vitest";
import { PptxRenderError } from "./errors";
import { slideSizePt } from "./slideSize";

describe("slideSizePt", () => {
  it("converts a 16:9 slide from CSS pixels to points", () => {
    expect(slideSizePt(1280, 720)).toEqual({ widthPt: 960, heightPt: 540 });
  });

  it("converts a 4:3 slide", () => {
    expect(slideSizePt(960, 720)).toEqual({ widthPt: 720, heightPt: 540 });
  });

  it.each([
    [0, 720],
    [1280, 0],
    [-1, 720],
    [Number.NaN, 720],
    [1280, Number.POSITIVE_INFINITY],
  ])("rejects the invalid size %s × %s as corrupt", (width, height) => {
    expect(() => slideSizePt(width, height)).toThrow(PptxRenderError);
    try {
      slideSizePt(width, height);
    } catch (error) {
      expect((error as PptxRenderError).code).toBe("corrupt");
    }
  });
});
