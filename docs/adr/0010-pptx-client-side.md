# 0010 — PPTX viewing and PDF export on the client

- Status: accepted
- Date: 2026-10-23

## Context

The viewer should open PowerPoint presentations with the same scope as Word documents (ADR 0003): read-only view,
export as PDF, print, and "Annotate as PDF". It must stay server-free so it also works offline in future Electron or
iOS builds.

## Decision

- Render PPTX to HTML/SVG in the browser with [`@aiden0z/pptx-renderer`](https://github.com/aiden0z/pptx-renderer)
  (Apache-2.0), lazily loaded. Each slide goes into its own `<section>` sized in points, so it fits the existing DOCX
  page pipeline unchanged.
- Reuse the DOCX export path: the SVG `foreignObject` rasteriser and pdf-lib assembly produce one image page per
  slide at the slide's size (e.g. 960 × 540 pt for 16:9). The rasteriser now also inlines SVG `<image>` references and
  inline-style background images, and converts `<canvas>` elements (ECharts charts) to images first.
- Printing prints the HTML rendering with charts converted to images, one slide per sheet at the slide size.
- The renderer runs with `externalMedia: "block"` (pictures or video linked by URL instead of embedded are not
  loaded, so opening a file contacts no other server) and `pdfjs: false` (no EMF previews with embedded PDFs).
- The DOCX and PPTX views share one component (`OfficeView`) and one OOXML container check (`classifyOoxmlContainer`).

## Consequences

- The exported PDF contains page images, not text, like DOCX exports.
- Fidelity depends on the renderer. Gaps known from its documentation: no full EMF/WMF rendering, bounded 3D and
  effects, no animations or transitions. Fonts must be installed or provided by the host; fonts embedded in the
  presentation are used on screen but fall back to installed fonts in the PDF export.
- The renderer adds ECharts (charts) and `mtx-decompressor` (MPL-2.0, embedded fonts) to the lazily loaded PPTX
  chunk; the main bundle does not grow. See THIRD_PARTY_NOTICES.md.
- All slides are rendered up front, like DOCX pages. Very large decks take longer to open; windowed rendering is a
  possible follow-up.
- Encrypted `.pptx` and legacy binary `.ppt` files are not ZIP archives; they are reported as unsupported files.

## Alternatives considered

| Option                  | Why not (for now)                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| LibreOffice on a server | Best fidelity and text PDFs, but needs a server; breaks offline/standalone use. Still possible as a later option.   |
| `pptx-glimpse`          | MIT, SVG per slide via resvg/wasm; its output does not fit the existing HTML page pipeline as directly.             |
| `pptx-preview`          | No release since 2025-10; `@aiden0z/pptx-renderer` is actively released and documents its fidelity testing.         |
| Renderer's `PptxViewer` | Brings its own scrolling, zoom and windowing, which would duplicate the viewer's status bar, zoom modes and paging. |
