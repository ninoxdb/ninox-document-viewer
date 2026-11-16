# 0003 — DOCX viewing and PDF export on the client

- Status: accepted
- Date: 2026-10-22

## Context

The Office viewer scope is DOCX only: view and export as PDF. The viewer must stay server-free so it also works
offline in future Electron or iOS builds.

## Decision

- Render DOCX to HTML in the browser with [`docx-preview`](https://github.com/VolodymyrBaydalka/docxjs) (Apache-2.0), lazily loaded.
- Export to PDF by rasterizing each rendered page (SVG `foreignObject` → canvas, 2× scale, JPEG) and assembling a PDF with pdf-lib. Page size follows the DOCX section size.
- Printing a DOCX prints the HTML rendering through the browser, so "Save as PDF" in the print dialog gives selectable, vector text.
- "Annotate as PDF" converts the DOCX and opens the result in the PDF viewer, so all annotation, stamp and signature tools work on Word documents too.

## Consequences

- The exported PDF contains page images, not text: no text search or selection in it. Size is roughly 250–800 KB per page.
- Fidelity depends on docx-preview: no automatic pagination of long sections (Word's stored page breaks are used), no fields (page numbers, TOC), limited floating images, text boxes and charts. Fonts the document uses must be installed or provided by the host.
- Works the same in Chromium, Firefox and WebKit (verified with Playwright).

## Alternatives considered

| Option                                                        | Why not (for now)                                                                                                                               |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| LibreOffice on a server                                       | Best fidelity and real text PDFs, but needs a server; breaks offline/standalone use. Possible later as an optional backend service of the host. |
| LibreOffice compiled to wasm (e.g. ZetaOffice)                | 50+ MB download, MPL/LGPL obligations; too heavy for a viewer.                                                                                  |
| mammoth.js                                                    | Converts to semantic HTML only; no page layout, headers or footers.                                                                             |
| Text-based PDF export (laying out the HTML text with pdf-lib) | Large effort to reproduce the layout; may follow later for searchable exports.                                                                  |
