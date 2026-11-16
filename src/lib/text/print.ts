import { escapeHtml } from "./html";

/** What to print from the text viewer. */
export interface TextPrintInput {
  /** Document title; browsers use it as the default "Save as PDF" file name. */
  title: string;
  /** Rendered Markdown, or highlighted source for the inside of a `<code>` element. */
  html: string;
  /** `markdown` prints `html` as a document, `code` as preformatted source. */
  kind: "markdown" | "code";
}

// Self-contained, because the print frame does not load the viewer's stylesheet. Token colours
// match the viewer's light theme.
const PRINT_CSS = `
@page { margin: 16mm; }
body { margin: 0; color: #1f2433; font: 11pt/1.5 "Noto Sans", "Segoe UI", system-ui, sans-serif; }
pre, code { font-family: "Noto Sans Mono", ui-monospace, monospace; font-size: 9.5pt; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
.markdown pre { margin: 0 0 1em; padding: 8px 10px; background: #f6f8fa; border-radius: 4px; break-inside: avoid; }
.markdown :not(pre) > code { padding: 0 3px; background: #f0f2f6; border-radius: 3px; }
.markdown h1, .markdown h2, .markdown h3 { break-after: avoid; line-height: 1.25; }
.markdown table { border-collapse: collapse; margin: 0 0 1em; }
.markdown th, .markdown td { border: 1px solid #d0d7de; padding: 4px 8px; }
.markdown blockquote { margin: 0 0 1em; padding-left: 12px; border-left: 3px solid #d0d7de; color: #57606a; }
.markdown img { max-width: 100%; }
.hljs-comment, .hljs-quote { color: #57606a; font-style: italic; }
.hljs-keyword, .hljs-selector-tag, .hljs-meta .hljs-keyword, .hljs-doctag { color: #cf222e; }
.hljs-string, .hljs-regexp, .hljs-meta .hljs-string { color: #0a3069; }
.hljs-number, .hljs-literal, .hljs-attr, .hljs-attribute, .hljs-variable, .hljs-property, .hljs-meta { color: #0550ae; }
.hljs-title, .hljs-section, .hljs-selector-id, .hljs-selector-class { color: #8250df; }
.hljs-built_in, .hljs-type, .hljs-symbol, .hljs-params { color: #953800; }
.hljs-tag, .hljs-name, .hljs-bullet { color: #116329; }
.hljs-addition { color: #116329; background: #dafbe1; }
.hljs-deletion { color: #82071e; background: #ffebe9; }
.hljs-emphasis { font-style: italic; }
.hljs-strong { font-weight: 700; }
`;

/**
 * Builds the complete HTML document that the browser prints for a text file. Text stays vector,
 * so "Save as PDF" in the print dialog gives selectable text.
 *
 * @param input - Title, content and how to lay it out.
 * @returns A standalone HTML document with inline styles.
 */
export function buildTextPrintDocument(input: TextPrintInput): string {
  const body =
    input.kind === "markdown"
      ? `<article class="markdown">${input.html}</article>`
      : `<pre><code>${input.html}</code></pre>`;
  return (
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(input.title)}</title>` +
    `<style>${PRINT_CSS}</style></head><body>${body}</body></html>`
  );
}
