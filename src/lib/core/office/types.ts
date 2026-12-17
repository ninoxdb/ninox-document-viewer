import type { OutlineNode } from "../pdfExtras";

/** Office formats the core reads. */
export type OfficeFormat = "docx" | "pptx" | "xlsx";

/**
 * What a section of an Office document is.
 *
 * - `page`: DOCX text between explicit or Word-rendered page breaks.
 * - `block`: a DOCX paragraph or table, when the document has no page breaks.
 * - `header`, `footer`: a DOCX header or footer part, once each.
 * - `footnotes`, `endnotes`: all DOCX footnotes or endnotes, numbered as referenced.
 * - `slide`: a PPTX slide with its speaker notes.
 * - `sheet`: an XLSX worksheet.
 */
export type OfficeSectionKind =
  "page" | "block" | "header" | "footer" | "footnotes" | "endnotes" | "slide" | "sheet";

/** A non-empty cell of a worksheet. */
export interface OfficeCell {
  /** A1 address, e.g. `B4`. */
  address: string;
  /** Zero-based row. */
  row: number;
  /** Zero-based column. */
  col: number;
  type: "text" | "number" | "boolean" | "error";
  /** The stored value: shared strings resolved, the cached result for formulas, dates as serial numbers. */
  value: string | number | boolean;
  /** The value as the viewer shows it, with the cell's number format. */
  text: string;
  /** Formula without the leading `=`, or null. Shared formulas are moved to this cell. */
  formula: string | null;
}

/** One section of an Office document's text, in reading order. */
export interface OfficeSection {
  /** Position in {@link OfficeDocument.sections}; also `pageIndex` of search matches and outline. */
  index: number;
  /** Stable id within the document, e.g. `page-2`, `slide-1`, `sheet-3`, `header-1`. */
  id: string;
  kind: OfficeSectionKind;
  /** Slide title, sheet name, or a label such as `Page 2` or `Header`. */
  title: string;
  /**
   * Plain text. Paragraphs end with a line break, table cells are separated by tabs. A slide's
   * speaker notes follow its text from {@link notesStart}; a sheet has one line per cell:
   * address, shown value and `=formula`, separated by tabs.
   */
  text: string;
  /** Offset in `text` where a slide's speaker notes start; null without notes or for other kinds. */
  notesStart: number | null;
  /** Cells of a sheet in row order; empty for other kinds. */
  cells: OfficeCell[];
}

/** What a parser returns. */
export interface OfficeContent {
  sections: OfficeSection[];
  outline: OutlineNode[];
}
