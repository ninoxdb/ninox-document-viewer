import type { DocumentModel, PageRef, SourceFile, SourceRegistry } from "../../model/types";
import { excerpt, findMatches } from "../../search";
import type { FormatLocale } from "../../xlsx/numberFormat";
import {
  CoreDocument,
  DEFAULT_MAX_MATCHES,
  registerOfficeReader,
  type CoreSearchMatch,
  type CoreSearchOptions,
  type CoreSearchResult,
  type OpenDocumentOptions,
} from "../document";
import { CoreError } from "../errors";
import type { PageText } from "../pdfExtras";
import { readDocx } from "./docx";
import { OfficeParts } from "./parts";
import { readPptx } from "./pptx";
import type { OfficeContent, OfficeFormat, OfficeSection } from "./types";
import { readXlsx } from "./xlsx";
import { DEFAULT_OFFICE_LIMITS, OfficePackage, type OfficeLimits } from "./zip";

/** Result of {@link OfficeDocument.search}: {@link CoreSearchResult} with Office matches. */
export interface OfficeSearchResult extends CoreSearchResult {
  /** The first `maxMatches` matches in section order. */
  matches: OfficeSearchMatch[];
}

/** A search hit in an Office document. `pageIndex` and `pageId` are those of the section. */
export interface OfficeSearchMatch extends CoreSearchMatch {
  /** The section the hit is in. */
  section: Pick<OfficeSection, "index" | "id" | "kind" | "title">;
  /** A sheet's cell the hit is in (A1 address), else null. */
  cell: string | null;
  /** Whether the hit is in a slide's speaker notes. */
  inNotes: boolean;
}

function readOnly(what: string): CoreError {
  return new CoreError(
    "READ_ONLY",
    `Office documents are read-only, as in the viewer: ${what} is not available`,
  );
}

/** Never returned; satisfies CoreDocument's constructor, whose model the getter hides. */
const NO_MODEL: DocumentModel = {
  kind: "pdf",
  name: "",
  pages: [],
  annotations: [],
  fields: [],
  formValues: {},
  bookmarks: [],
  attachments: [],
  layerVisibility: {},
};

/**
 * A DOCX, PPTX or XLSX file opened read-only, as the viewer shows it: text per section (see
 * {@link OfficeSection}), search and outline. `pageText(i)` and `search` work as for a PDF with
 * sections in place of pages (no text positions or quads). There is no model: `model`, the
 * mutations, XFDF, exports, rendering and every function that writes throw `CoreError`
 * `READ_ONLY`.
 */
export class OfficeDocument extends CoreDocument {
  override readonly kind = "office" as const;
  /** The file format, read from the content. */
  readonly format: OfficeFormat;
  /** File name as passed to `openDocument`. */
  readonly name: string;
  /** Text sections in reading order. */
  readonly sections: readonly OfficeSection[];

  /** @internal Use `openDocument`. */
  constructor(format: OfficeFormat, name: string, content: OfficeContent) {
    super({
      model: NO_MODEL,
      sources: new Map(),
      pdfDocs: new Map(),
      sourcedIds: new Set(),
      foreignIds: new Set(),
      outline: content.outline,
      attachments: [],
      layers: [],
      signatureFields: [],
      warnings: [],
      xfdf: null,
      maxPixels: 0,
    });
    this.format = format;
    this.name = name;
    this.sections = content.sections;
  }

  /** @throws {CoreError} `READ_ONLY`: an Office document has no editable model. */
  override get model(): DocumentModel {
    throw readOnly("the document model");
  }

  /** @throws {CoreError} `READ_ONLY`. */
  override get sources(): SourceRegistry {
    throw readOnly("export");
  }

  /** @throws {CoreError} `READ_ONLY`. */
  override get firstSource(): SourceFile {
    throw readOnly("export");
  }

  /** @throws {CoreError} `READ_ONLY`. */
  override get sourcedIds(): ReadonlySet<string> {
    throw readOnly("XFDF");
  }

  /** @throws {CoreError} `READ_ONLY`. */
  override get foreignIds(): ReadonlySet<string> {
    throw readOnly("export");
  }

  /** @throws {CoreError} `READ_ONLY`. */
  override addSource(): void {
    throw readOnly("adding files");
  }

  #section(index: number | PageRef): OfficeSection {
    if (this.closed) throw new CoreError("CLOSED", "The document was closed");
    const section = typeof index === "number" ? this.sections[index] : undefined;
    if (!section) {
      throw new CoreError(
        "PAGE_OUT_OF_RANGE",
        `Section index ${String(typeof index === "number" ? index : index.id)} is outside the document (${this.sections.length} sections)`,
      );
    }
    return section;
  }

  /**
   * Text of a section, as `pageText` of a PDF without positions.
   *
   * @param index - Zero-based index into {@link sections}.
   * @returns The text; `itemStarts` and `items` are empty.
   * @throws {CoreError} `PAGE_OUT_OF_RANGE`, `CLOSED`.
   */
  override pageText(index: number | PageRef): Promise<PageText> {
    try {
      return Promise.resolve({ text: this.#section(index).text, itemStarts: [], items: [] });
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /**
   * Searches the text of every section, as the viewer's search: whitespace in the term matches any
   * whitespace. Same options and result as {@link CoreDocument.search}; linear in the text and the
   * number of hits.
   *
   * @param term - Search term.
   * @param options - Case and whole-word matching (default neither) and `maxMatches` (default
   *   {@link DEFAULT_MAX_MATCHES}).
   * @returns The first `maxMatches` matches in section order with excerpt, section, cell and
   *   whether in speaker notes (`quadPoints` is empty: Office documents take no text markup);
   *   `truncated` when the document has more.
   * @throws {CoreError} `CLOSED`.
   * @throws {RangeError} When `maxMatches` is not a positive integer.
   */
  override async search(
    term: string,
    options: CoreSearchOptions = {},
  ): Promise<OfficeSearchResult> {
    if (this.closed) throw new CoreError("CLOSED", "The document was closed");
    const { caseSensitive = false, wholeWord = false, maxMatches = DEFAULT_MAX_MATCHES } = options;
    if (!Number.isInteger(maxMatches) || maxMatches < 1)
      throw new RangeError(`maxMatches must be a positive integer, got ${maxMatches}`);
    const found = findMatches(
      this.sections.map((s) => s.text),
      term,
      { caseSensitive, wholeWord },
      maxMatches + 1,
    );
    const truncated = found.length > maxMatches;
    // Matches arrive in order, so one forward walk over each sheet's lines finds every cell.
    let lines: number[] = [];
    let line = 0;
    let current = -1;
    const matches = found.slice(0, maxMatches).map((match): OfficeSearchMatch => {
      const section = this.sections[match.pageIndex];
      let cell: string | null = null;
      if (section.kind === "sheet") {
        if (current !== section.index) {
          current = section.index;
          lines = lineStarts(section.text);
          line = 0;
        }
        while (line + 1 < lines.length && lines[line + 1] <= match.start) line++;
        cell = section.cells[line].address;
      }
      return {
        ...match,
        pageId: section.id,
        excerpt: excerpt(section.text, match),
        quadPoints: [],
        section: { index: section.index, id: section.id, kind: section.kind, title: section.title },
        cell,
        inNotes: section.notesStart !== null && match.start >= section.notesStart,
      };
    });
    return { matches, truncated };
  }

  /** @throws {CoreError} `READ_ONLY`: quads are for text markup, which Office documents take none of. */
  override textQuads(): Promise<number[]> {
    return Promise.reject(readOnly("text markup"));
  }
}

/** Start offset of each line: a sheet has one line per cell, in the order of `cells`. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

/** A non-negative number rounded down, or undefined for anything else (keeps the default). */
function validLimit(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined;
}

/**
 * Opens an Office file read-only.
 *
 * @param bytes - File contents.
 * @param format - Format detected from the content.
 * @param options - `name`, `officeLimits`, `locale`; `xfdf` is refused.
 * @returns The document.
 * @throws {CoreError} `LIMIT_EXCEEDED`, `DAMAGED_FILE`, `UNSUPPORTED_FILE` (encrypted entries),
 *   `READ_ONLY` when `xfdf` is given.
 */
export function openOffice(
  bytes: Uint8Array,
  format: OfficeFormat,
  options: OpenDocumentOptions,
): OfficeDocument {
  if (options.xfdf !== undefined && options.xfdf.trim() !== "") throw readOnly("XFDF");
  // Only set, valid numbers replace a default: `{ maxEntries: undefined }` keeps the check on.
  const limits: OfficeLimits = { ...DEFAULT_OFFICE_LIMITS };
  for (const key of Object.keys(limits) as (keyof OfficeLimits)[]) {
    limits[key] = validLimit(options.officeLimits?.[key]) ?? limits[key];
  }
  const parts = new OfficeParts(new OfficePackage(bytes, limits), limits.maxXmlDepth);
  const locale: FormatLocale = options.locale ?? "en-US";
  const content =
    format === "docx"
      ? readDocx(parts)
      : format === "pptx"
        ? readPptx(parts)
        : readXlsx(parts, locale, limits.maxCells);
  return new OfficeDocument(format, options.name ?? "document", content);
}

registerOfficeReader(openOffice);
