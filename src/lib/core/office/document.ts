import type { DocumentModel, PageRef, SourceFile, SourceRegistry } from "../../model/types";
import { excerpt, findMatches, type SearchOptions } from "../../search";
import type { FormatLocale } from "../../xlsx/numberFormat";
import {
  CoreDocument,
  registerOfficeReader,
  type CoreSearchMatch,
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
   * whitespace.
   *
   * @param term - Search term.
   * @param options - Case and whole-word matching; default neither.
   * @returns Matches in section order with excerpt, section, cell and whether in speaker notes;
   *   `quadPoints` is empty (Office documents take no text markup).
   * @throws {CoreError} `CLOSED`.
   */
  override async search(
    term: string,
    options: SearchOptions = { caseSensitive: false, wholeWord: false },
  ): Promise<OfficeSearchMatch[]> {
    if (this.closed) throw new CoreError("CLOSED", "The document was closed");
    const texts = this.sections.map((s) => s.text);
    return findMatches(texts, term, options).map((match) => {
      const section = this.sections[match.pageIndex];
      return {
        ...match,
        pageId: section.id,
        excerpt: excerpt(section.text, match),
        quadPoints: [],
        section: { index: section.index, id: section.id, kind: section.kind, title: section.title },
        cell: section.kind === "sheet" ? cellAt(section, match.start) : null,
        inNotes: section.notesStart !== null && match.start >= section.notesStart,
      };
    });
  }

  /** @throws {CoreError} `READ_ONLY`: quads are for text markup, which Office documents take none of. */
  override textQuads(): Promise<number[]> {
    return Promise.reject(readOnly("text markup"));
  }
}

/** The cell whose line of a sheet's text contains an offset: one line per cell, in order. */
function cellAt(section: OfficeSection, offset: number): string | null {
  let line = 0;
  let at = section.text.indexOf("\n");
  while (at >= 0 && at < offset) {
    line++;
    at = section.text.indexOf("\n", at + 1);
  }
  return section.cells[line]?.address ?? null;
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
  const limits: OfficeLimits = { ...DEFAULT_OFFICE_LIMITS, ...options.officeLimits };
  const parts = new OfficeParts(new OfficePackage(bytes, limits), limits.maxXmlDepth);
  const locale: FormatLocale = options.locale ?? "en-US";
  const content =
    format === "docx"
      ? readDocx(parts)
      : format === "pptx"
        ? readPptx(parts)
        : readXlsx(parts, locale);
  return new OfficeDocument(format, options.name ?? "document", content);
}

registerOfficeReader(openOffice);
