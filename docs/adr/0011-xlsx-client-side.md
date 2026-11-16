# 0011 — XLSX viewing and PDF export on the client

- Status: accepted
- Date: 2026-10-23

## Context

The viewer should open Excel workbooks with the same scope as Word documents and presentations (ADR 0003, 0010):
read-only view, export as PDF, print, and "Annotate as PDF". It must stay server-free so it also works offline in
future Electron or iOS builds. Spreadsheets have no fixed pages, so the viewer also has to decide how a sheet is
split into pages.

## Decision

- Parse XLSX in the browser with our own reader in `src/lib/xlsx`, built on `fflate` (already a dependency):
  workbook, relationships, shared strings, styles, theme colours and worksheets. Only `.xml`/`.rels` parts are
  decompressed, with size limits against ZIP bombs; files with more than 500,000 cells to lay out are refused.
- Show the cached values Excel saved; formulas are not evaluated.
- Format values with our own implementation of Excel number format codes (sections, conditions, colours,
  thousands scaling, percent, scientific, fractions, dates, times, elapsed time, 1900/1904 date systems). Separators,
  month and day names, TRUE/FALSE and the locale-dependent built-in formats 14 and 22 follow the UI language
  (every language of [ADR 0014](0014-ui-languages.md) has its own table entries).
- Lay sheets out as printed pages: paper size, orientation, margins, scale or fit-to-page, print areas, manual page
  breaks and page order from the sheet's page setup. Sheets without `<pageSetup>` print on A4 portrait, scaled so all
  columns fit the page width. Hidden rows, columns and sheets are left out.
- Render each page as an HTML table inside a `<section>` sized in points, so the DOCX/PPTX page pipeline (rasteriser,
  pdf-lib assembly, printing, `OfficeView`) is reused. The cell stylesheet is generated per workbook and tagged so the
  rasteriser embeds it in its snapshots. All workbook text is escaped and font names are sanitised before they reach
  HTML or CSS.
- Gridlines: shown on screen when the sheet view shows them; printed and exported only when the sheet's print
  options ask for them, as in Excel.
- `OfficeView` gained an optional section picker; workbooks use it to jump to a worksheet.

## Consequences

- No new runtime dependency; the reader is about 2,800 lines (with documentation) of unit-tested code we maintain.
- The exported PDF contains page images, not text, like DOCX and PPTX exports.
- Not shown: pictures, charts, comments, conditional formatting, pattern and gradient fills, rich text formatting
  within a cell, headers/footers and repeated print titles. Column widths approximate Excel's digit-width unit from the
  default font size, so text can wrap or clip slightly differently from Excel when Calibri is not installed.
- Encrypted `.xlsx`, legacy `.xls` and binary `.xlsb` files are reported as unsupported files.
- Parsing runs on the main thread; very large workbooks block the UI while they open.

## Alternatives considered

| Option                      | Why not (for now)                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| SheetJS (`xlsx` on npm)     | The npm release is frozen at 0.18.5; newer builds ship only from the vendor's CDN. Styles are reserved for the paid tier. |
| ExcelJS                     | Reads styles, but no release since 4.4.0; inactive.                                                                       |
| `hucre`, `@office-kit/xlsx` | Actively released (MIT) but young (office-kit is pre-1.0); reading fidelity would need evaluation first.                  |
| Univer                      | Full spreadsheet engine with its own UI, several MB; its chrome would duplicate the viewer's zoom and paging.             |
| LibreOffice on a server     | Best fidelity and text PDFs, but needs a server; breaks offline/standalone use. Still possible as a later option.         |
