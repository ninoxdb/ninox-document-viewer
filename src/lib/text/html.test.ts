import { describe, expect, it } from "vitest";
import { escapeHtml } from "./html";

describe("escapeHtml", () => {
  it("escapes markup characters and double quotes", () => {
    expect(escapeHtml(`<a href="x">Tom & Jerry</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/a&gt;",
    );
  });

  it("escapes an ampersand that already looks like an entity", () => {
    expect(escapeHtml("&lt;")).toBe("&amp;lt;");
  });

  it("returns an empty string unchanged", () => {
    expect(escapeHtml("")).toBe("");
  });

  it("leaves single quotes and other text unchanged", () => {
    expect(escapeHtml("it's plain")).toBe("it's plain");
  });
});
