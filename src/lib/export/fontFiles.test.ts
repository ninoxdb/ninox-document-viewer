import { describe, expect, it } from "vitest";
import { fontFileFor } from "./fontFiles";

describe("fontFileFor", () => {
  it("maps Helvetica, Times and Courier to Noto Sans, Serif and Sans Mono", () => {
    expect(fontFileFor("Helvetica", false, false)).toEqual({
      packageName: "@fontsource/noto-sans",
      fileName: "noto-sans-latin-400-normal.woff",
      syntheticItalic: false,
    });
    expect(fontFileFor("Times", true, true).fileName).toBe("noto-serif-latin-700-italic.woff");
    expect(fontFileFor("Courier", true, false).fileName).toBe(
      "noto-sans-mono-latin-700-normal.woff",
    );
  });

  it("falls back to the upright mono face and flags synthetic italics", () => {
    expect(fontFileFor("Courier", false, true)).toEqual({
      packageName: "@fontsource/noto-sans-mono",
      fileName: "noto-sans-mono-latin-400-normal.woff",
      syntheticItalic: true,
    });
  });

  it("names the Latin-extended and Cyrillic subset files", () => {
    expect(fontFileFor("Helvetica", true, false, "latin-ext").fileName).toBe(
      "noto-sans-latin-ext-700-normal.woff",
    );
    expect(fontFileFor("Times", false, true, "cyrillic").fileName).toBe(
      "noto-serif-cyrillic-400-italic.woff",
    );
  });

  it("treats unknown families as Helvetica", () => {
    expect(fontFileFor("Comic" as never, false, false).packageName).toBe("@fontsource/noto-sans");
  });
});
