# 0007 — PDF/A export and validation

- Status: accepted
- Date: 2026-10-22

## Context

Users must be able to save as PDF/A, in particular PDF/A-3 (which allows arbitrary attachments, e.g. e-invoices).
The output has to match the specification, not only carry a PDF/A label. Source documents can contain content
that violates PDF/A (non-embedded fonts, missing appearance streams) which the viewer cannot repair without
re-rendering pages.

## Decision

- Offer PDF/A-1b, PDF/A-2b and PDF/A-3b (level b, visual conformance).
- Use `@cantoo/pdf-lib`'s `convertToPDFA()` for the structural parts (XMP with `pdfaid`, sRGB OutputIntent, `/ID`, Info/XMP sync) and add what it does not cover:
  - every text the exporter draws (free text, stamps, form fields) uses embedded Noto fonts — never the standard 14 fonts;
  - every annotation gets an appearance stream and the Print flag; no Hidden/NoView flags;
  - PDF/A-1: no transparency (opacity forced to 1, highlights drawn as outlines), polygons/polylines written as ink annotations (PDF/A-1 predates those types);
  - JavaScript and Launch actions are removed; `NeedAppearances` is not set;
  - attachments: none for A-1 (dropped with a warning), only PDF files for A-2, any file for A-3, each with `/AFRelationship` and listed in the catalog `/AF`;
  - encryption is refused (`ExportError` `PDFA_ENCRYPTION`).
- Problems in the source content that can be detected cheaply (non-embedded fonts, subset fonts without `/CIDSet` for A-1, annotations without appearance) are reported as export warnings and shown to the user. The source content is not modified.
- Validation with [veraPDF](https://verapdf.org) in development: `scripts/verapdf.sh` installs Java (via mise) and veraPDF into `.tools/`; `node scripts/verapdf-exports.ts [--samples]` exports a synthetic document with every annotation type, every form field type, bookmarks, image and blank pages and attachments, in each flavour, with and without flattening, and validates them.

## Consequences

- All synthetic exports pass veraPDF 1.30.3 for PDF/A-1b, 2b and 3b.
- Sources with non-embedded fonts (common in generated PDFs) still fail validation; the user sees a warning naming the problem. Fixing them would need font substitution or rasterization, which changes the document.
- The bundled fonts cover Latin scripts. Other scripts are replaced with `?` in exporter-drawn text (warning `FONT_MISSING_GLYPHS`) until fallback fonts are added.
- veraPDF (GPL-3.0/MPL-2.0) is a development tool only and is never bundled.

## Alternatives considered

- **Rasterize every page for PDF/A:** always conformant, but loses text, links and file size; not acceptable as default.
- **Server-side conversion (Ghostscript):** AGPL and needs a server.
- **Level u/a conformance:** needs Unicode mapping or tagged structure for all source content, which can't be guaranteed for arbitrary inputs.
