import { describe, expect, it } from "vitest";
import { formatSize, formatWhen } from "./format";

describe("formatSize", () => {
  it.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [2048, "2.0 KB"],
    [1.5 * 1024 * 1024, "1.5 MB"],
  ])("formats %d bytes as %s", (bytes, text) => {
    expect(formatSize(bytes)).toBe(text);
  });
});

describe("formatWhen", () => {
  it("returns an empty string for an unknown time", () => {
    expect(formatWhen(null, "en-US")).toBe("");
    expect(formatWhen(undefined, "en-US")).toBe("");
  });

  it("uses two-digit day and month", () => {
    expect(formatWhen(new Date(2026, 0, 4, 9, 5).getTime(), "en-US")).toMatch(/^01\/04\/2026/);
  });
});
