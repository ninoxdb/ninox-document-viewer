import { describe, expect, it } from "vitest";
import { hexToRgb } from "./color";

describe("hexToRgb", () => {
  it("converts #RRGGBB to components in 0..1", () => {
    expect(hexToRgb("#FF8000")).toEqual([1, 0.502, 0]);
  });

  it("accepts colours without # and in lower case", () => {
    expect(hexToRgb("00ff00")).toEqual([0, 1, 0]);
  });

  it("returns black for malformed input", () => {
    expect(hexToRgb("red")).toEqual([0, 0, 0]);
    expect(hexToRgb("")).toEqual([0, 0, 0]);
  });
});
