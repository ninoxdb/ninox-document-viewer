import { describe, expect, it } from "vitest";
import { buildTextPrintDocument } from "./print";

describe("buildTextPrintDocument", () => {
  it("wraps rendered Markdown in an article", () => {
    const html = buildTextPrintDocument({ title: "a.md", html: "<h1>Hi</h1>", kind: "markdown" });

    expect(html).toContain('<body><article class="markdown"><h1>Hi</h1></article></body>');
  });

  it("wraps highlighted code in pre and code", () => {
    const html = buildTextPrintDocument({ title: "a.ts", html: "x &lt; 1", kind: "code" });

    expect(html).toContain("<body><pre><code>x &lt; 1</code></pre></body>");
  });

  it("escapes the title", () => {
    const html = buildTextPrintDocument({ title: "</title><b>", html: "", kind: "code" });

    expect(html).toContain("<title>&lt;/title&gt;&lt;b&gt;</title>");
  });

  it("includes the print styles and a UTF-8 charset", () => {
    const html = buildTextPrintDocument({ title: "", html: "", kind: "code" });

    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain(".hljs-keyword");
  });
});
