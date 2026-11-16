import { describe, expect, it } from "vitest";
import { SAMPLE_MARKDOWN } from "../../../tests/fixtures/text/factories";
import { renderMarkdown } from "./markdown";

describe("renderMarkdown", () => {
  it("renders headings, emphasis, lists and tables", () => {
    const html = renderMarkdown(SAMPLE_MARKDOWN);

    expect(html).toContain("<h1>Project notes</h1>");
    expect(html).toContain("<em>emphasis</em>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<code>inline code</code>");
    expect(html).toContain("<li>first item</li>");
    expect(html).toContain("<th>Region</th>");
  });

  it("highlights fenced code by its language", () => {
    const html = renderMarkdown("```ts\nconst a = 1;\n```");

    expect(html).toContain('<code class="language-ts"><span class="hljs-keyword">const</span>');
  });

  it("escapes fenced code without a language", () => {
    expect(renderMarkdown("```\n<b>\n```")).toContain("<code>&lt;b&gt;\n</code>");
  });

  it("escapes raw HTML instead of rendering it", () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">');

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("drops javascript: links", () => {
    expect(renderMarkdown("[click](javascript:alert(1))")).not.toContain("href");
  });

  it("opens external links in a new tab without opener", () => {
    expect(renderMarkdown("[site](https://example.com)")).toContain(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">site</a>',
    );
  });

  it("keeps in-page anchors in the same tab", () => {
    expect(renderMarkdown("[up](#top)")).toContain('<a href="#top">up</a>');
  });

  it("turns bare URLs into links", () => {
    expect(renderMarkdown("see https://example.com")).toContain('href="https://example.com"');
  });

  it("replaces a remote image with a link labelled with its alt text", () => {
    expect(renderMarkdown("![Logo *x*](https://example.com/a.png)")).toContain(
      '<a href="https://example.com/a.png" target="_blank" rel="noopener noreferrer">Logo x</a>',
    );
  });

  it("labels a remote image link with its URL when the alt text is empty", () => {
    expect(renderMarkdown("![](https://example.com/a.png)")).toContain(
      'rel="noopener noreferrer">https://example.com/a.png</a>',
    );
  });

  it("shows embedded data: images", () => {
    const src = "data:image/png;base64,iVBORw0KGgo=";

    expect(renderMarkdown(`![dot](${src})`)).toContain(`<img src="${src}" alt="dot">`);
  });

  it("adds no source line attributes by default", () => {
    expect(renderMarkdown("# Title")).not.toContain("data-source-line");
  });

  it("marks block elements with their zero-based source line when asked", () => {
    const html = renderMarkdown("# Title\n\ntext\n\n- a\n- b\n\n```\ncode\n```", {
      sourceLines: true,
    });

    expect(html).toContain('<h1 data-source-line="0">Title</h1>');
    expect(html).toContain('<p data-source-line="2">text</p>');
    expect(html).toContain('<ul data-source-line="4">');
    expect(html).toContain('<li data-source-line="5">');
    expect(html).toContain('<code data-source-line="7">');
  });

  it("adds no sections or fold buttons by default", () => {
    const html = renderMarkdown("# A\n\ntext");

    expect(html).not.toContain("<section");
    expect(html).not.toContain("<button");
  });

  it("wraps each heading and its content in a foldable section", () => {
    const html = renderMarkdown("intro\n\n# A\n\ntext\n\n# B", { foldable: true });

    expect(html).toBe(
      "<p>intro</p>\n" +
        '<section class="nxdv-md-section" data-section="0">\n' +
        '<div class="nxdv-md-heading"><button type="button" class="nxdv-fold" data-section="0" aria-expanded="true" aria-label="A"></button><h1>A</h1></div>\n' +
        "<p>text</p>\n" +
        "</section>\n" +
        '<section class="nxdv-md-section" data-section="1">\n' +
        '<div class="nxdv-md-heading"><button type="button" class="nxdv-fold" data-section="1" aria-expanded="true" aria-label="B"></button><h1>B</h1></div>\n' +
        "</section>\n",
    );
  });

  it("nests sections of lower-level headings and closes them at the next higher heading", () => {
    const html = renderMarkdown("# A\n## A1\n### A1a\n## A2\n# B", { foldable: true });
    const structure = html
      .match(/<section[^>]*data-section="\d"|<\/section>/g)
      ?.map((tag) => (tag === "</section>" ? ")" : `(${tag.slice(-2, -1)}`));

    expect(structure?.join("")).toBe("(0(1(2))(3))(4)");
  });

  it("marks collapsed sections and their buttons", () => {
    const html = renderMarkdown("# A\n# B", { foldable: true, collapsed: new Set([1]) });

    expect(html).toContain('<section class="nxdv-md-section" data-section="0">');
    expect(html).toContain('<section class="nxdv-md-section" data-section="1" data-collapsed>');
    expect(html).toContain('data-section="1" aria-expanded="false" aria-label="B"');
  });

  it("labels the fold button with the heading's plain text, escaped", () => {
    expect(renderMarkdown('# Use *"quotes"* & <b>', { foldable: true })).toContain(
      'aria-label="Use &quot;quotes&quot; &amp; &lt;b&gt;"',
    );
  });

  it("does not make headings inside block quotes or lists foldable", () => {
    const html = renderMarkdown("> # Quoted\n\n- # Listed", { foldable: true });

    expect(html).not.toContain("<section");
  });

  it("keeps source line attributes on folded headings", () => {
    expect(renderMarkdown("# A", { foldable: true, sourceLines: true })).toContain(
      '</button><h1 data-source-line="0">A</h1></div>',
    );
  });

  it("returns an empty string for empty input", () => {
    expect(renderMarkdown("")).toBe("");
  });
});
