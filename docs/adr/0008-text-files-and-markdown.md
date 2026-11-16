# 0008 — Text files, Markdown preview and syntax highlighting

- Status: accepted; editor and scroll-sync measurement superseded by [0009](0009-codemirror-editor.md)
- Date: 2026-10-23

## Context

Users also attach plain text, Markdown, configuration and source files. The viewer should open them, highlight their
syntax, render Markdown, and allow editing and saving. Like the rest of the viewer it must run without a server and
must never execute content from the file in the host page.

## Decision

- **Detection:** a file is text when its extension is a known text format (`src/lib/text/languages.ts`), or when its
  content is UTF-16 with a byte order mark or valid UTF-8 without NUL bytes in the first 8 KB. PDF, image, DOCX and
  XFDF detection take precedence.
- **Decoding:** UTF-8 (with or without BOM), UTF-16 LE/BE (BOM), otherwise Windows-1252. Line endings are normalised to
  LF for editing. Saving writes UTF-8 and restores CRLF and the BOM if the original had them.
- **Markdown:** [markdown-it](https://github.com/markdown-it/markdown-it) (MIT) with `html: false`, so raw HTML is
  shown as text and no sanitizer is needed; its link validation drops `javascript:`, `vbscript:`, `file:` and non-image
  `data:` URLs. Links open in a new tab with `rel="noopener noreferrer"`. Remote images are rendered as links instead
  of being fetched, so previewing a file does not contact third-party servers; embedded `data:` images are shown.
- **Highlighting:** (now only for code blocks in the preview and for printing, see 0009)
  [highlight.js](https://highlightjs.org/) (BSD-3-Clause) core with 17 registered languages, on a
  private instance so a host page's own highlight.js configuration is unaffected. Theme colours are CSS variables per
  light/dark theme and meet WCAG AA contrast.
- **Editor (superseded by 0009):** a transparent `<textarea>` over a highlighted `<pre>` with identical font metrics. The browser handles
  caret, selection, undo, IME and accessibility; no editor framework is needed. Above 200,000 characters the overlay
  is switched off and the textarea shows plain text, because re-highlighting on every keystroke gets slow.
- Both libraries are loaded lazily with the text view (`src/lib/text/index.ts`), so opening PDFs costs nothing extra.
- Markdown has three views: source, preview, and split (side by side; stacked below 768 px width), switched with
  icon buttons. The preview re-renders 300 ms after the last change (see [0017](0017-html-preview-sandbox.md)).
- Split view scrolls in sync by content, not by percentage: rendered blocks carry `data-source-line`, the position of
  that line in the highlighted source is measured with DOM ranges, and scroll offsets are interpolated between these
  anchors (`src/lib/text/scrollSync.ts`). Only the pane the user interacts with drives the other, so synced scrolls
  never feed back. Anchors are re-measured after edits and size changes. Without the highlighted copy (very large
  files) only start and end are anchored, which is proportional scrolling.
- The Markdown view and scroll sync are user settings (`markdownView`, `markdownScrollSync`) in the persisted
  settings record, so they apply to every Markdown file and survive reloads. Sync can be toggled in split view.
- Printing writes the rendered Markdown or highlighted source into a print frame, so text stays selectable in
  "Save as PDF", as for DOCX.

## Consequences

- Files read as UTF-16 or Windows-1252 become UTF-8 when saved.
- Lines always wrap; there are no line numbers, folding, search-and-replace or multiple cursors.
- Relative links and images in Markdown do not resolve, because the viewer has no file system context.
- Saving downloads the file through the `PlatformAdapter`; hosts have no callback for edited text yet.

## Alternatives considered

| Option                        | Why not                                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| marked + DOMPurify            | marked passes raw HTML through, so a sanitizer is required; one more dependency and a larger attack surface.      |
| CodeMirror 6 / Monaco         | Full editors with line numbers and search, but 150 KB–several MB; far beyond "basic" highlighting.                |
| Own Markdown parser/tokenizer | No new dependencies, but lower fidelity (tables, nested lists, edge cases) and more code to maintain.             |
| Shiki / Prism                 | Shiki ships large grammars and WASM; Prism's maintenance has slowed. highlight.js is small and actively released. |
