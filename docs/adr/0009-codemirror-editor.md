# 0009 — CodeMirror 6 as text editor

- Status: accepted
- Date: 2026-10-23
- Supersedes: the editor part of [0008](0008-text-files-and-markdown.md)

## Context

The text viewer needs line numbers and folding: JSON objects and arrays, Markdown heading sections, and "collapse
all" / "expand all". The editor from 0008 is a transparent `<textarea>` over a highlighted copy. A textarea cannot
hide lines, so folding while editing is not possible with it. Line numbers next to wrapped lines would also need
per-line measuring.

## Decision

- The source pane uses [CodeMirror 6](https://codemirror.net/) (MIT): `@codemirror/state`, `view`, `language`,
  `commands`, Lezer grammars for JSON, Markdown (GFM), JavaScript/TypeScript, Python, Java, Rust, PHP, SQL, XML/HTML,
  CSS, YAML and Go, and `@codemirror/legacy-modes` for shell, C#, diff and INI/TOML.
- `src/lib/text/editor.browser.ts` wraps it: `createTextEditor()` loads the file's grammar with a dynamic import (one
  chunk per language) and returns a small interface (line numbers on/off, fold all, unfold all, line positions).
  Fenced code blocks in Markdown load their grammar on demand.
- Folding uses the grammars' fold information: fold markers in the gutter, CodeMirror's fold keymap (fold / unfold at
  the cursor: `Ctrl+Shift+[` / `]`, on macOS `Cmd+Alt+[` / `]`; fold / unfold all: `Ctrl+Alt+[` / `]`), plus
  "Collapse all" / "Expand all" buttons for languages that support folding
  (`supportsFolding()` in `languages.ts`). Plain text, shell, C#, diff and INI have no fold information.
- The Markdown preview folds too: markdown-it wraps every top-level heading and its content in a `<section>`, with a
  disclosure button (`aria-expanded`, named after the heading) next to the heading. The collapsed sections live in
  component state; collapse/expand all act on every visible pane. Printing always prints everything expanded.
- Line numbers are a persisted user setting (`textLineNumbers`, off by default).
- Highlight colours stay the viewer's `--ndv-code-*` CSS variables, so both themes and the AA contrast carry over.
- Tab is not bound in the editor, so keyboard users can leave it (no focus trap). The content element gets an explicit
  `tabindex="0"` so accessibility checkers see focusable content in the scroll container.
- Split-view scroll sync takes line positions from CodeMirror (`lineBlockAt`) instead of DOM ranges. CodeMirror only
  measures lines near its viewport and estimates the rest, so the sync re-aligns after the editor has measured
  (two frames later) and whenever either pane's content changes size. Blocks inside collapsed preview sections are
  skipped.
- The editor stays mounted (hidden) in preview-only mode, so undo history and folds survive switching views.

## Consequences

- The editor chunk is about 315 KB minified (about 100 KB gzipped), plus one chunk per language, loaded only when a
  text file is opened. PDFs and images are unaffected; the main bundle does not contain CodeMirror.
- The 200,000-character limit of the overlay editor is gone: CodeMirror renders only the visible lines and highlights
  incrementally.
- End-to-end tests read the editor's text line by line, because it is a `contenteditable` element, not a textarea.
- Fold state is not persisted; it belongs to the open file.

## Alternatives considered

| Option                    | Why not                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| Keep the textarea overlay | Line numbers possible, folding only in a separate read-only mode that blocks editing.    |
| Monaco                    | Several MB, workers, weaker on mobile; far more than this viewer needs.                  |
| CodeMirror 5              | Unmaintained in favour of 6; no Lezer grammars, weaker accessibility and mobile support. |
| Fold only in the preview  | Does not help for JSON, which has no preview.                                            |
