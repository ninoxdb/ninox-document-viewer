import { describe, expect, it } from "vitest";
import { highlightCode, MAX_HIGHLIGHT_LENGTH } from "./highlight";

describe("highlightCode", () => {
  it("marks keywords, strings and numbers", () => {
    const html = highlightCode('const name = "x"; let n = 1;', "typescript");

    expect(html).toContain('<span class="hljs-keyword">const</span>');
    expect(html).toContain('<span class="hljs-string">&quot;x&quot;</span>');
    expect(html).toContain('<span class="hljs-number">1</span>');
  });

  it("marks comments", () => {
    expect(highlightCode("# note", "python")).toBe('<span class="hljs-comment"># note</span>');
  });

  it("escapes markup in the source", () => {
    const html = highlightCode("<b>&</b>", "xml");

    expect(html).not.toContain("<b>");
    expect(html).toContain("&amp;");
  });

  it("only escapes plain text", () => {
    expect(highlightCode("if <x>", "plaintext")).toBe("if &lt;x&gt;");
  });

  it("returns an empty string for empty code", () => {
    expect(highlightCode("", "json")).toBe("");
  });

  it("highlights code exactly at the length limit", () => {
    const code = `1${" ".repeat(MAX_HIGHLIGHT_LENGTH - 1)}`;

    expect(highlightCode(code, "json")).toContain("hljs-number");
  });

  it("only escapes code longer than the limit", () => {
    const code = `1${" ".repeat(MAX_HIGHLIGHT_LENGTH)}<`;

    expect(highlightCode(code, "json")).toBe(`1${" ".repeat(MAX_HIGHLIGHT_LENGTH)}&lt;`);
  });

  it("does not throw on code that is invalid for the language", () => {
    expect(() => highlightCode("{ not: json ]", "json")).not.toThrow();
  });
});
