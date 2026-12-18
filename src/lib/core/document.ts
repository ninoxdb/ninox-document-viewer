import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildPdf, type ExportWarning } from "../export";
import { nodeFontProvider } from "../export/fonts.node";
import { detectFileKind, detectImageFormat } from "../fileType";
import { ImageDecodeError } from "../image/decodeError";
import { createId } from "../model/id";
import { addAttachment, insertPages } from "../model/mutations";
import type {
  AttachmentRelationship,
  DocumentModel,
  PageRef,
  PdfProtection,
  PdfRect,
  PdfVersion,
  SourceFile,
  SourceRegistry,
  StampAnnotation,
  StampAppearance,
} from "../model/types";
import { translateAnnotation } from "../annotations/ops";
import { parseSigningLine } from "../annotations/signingLine";
import type { SourceLayers } from "../pdf/layers";
import { closePdfNode, openPdfNode } from "../pdf/pdfjs.node";
import { readSignatureInfo, type SignatureInfo } from "../pdf/signatureInfo";
import { excerpt, findMatches, type SearchMatch, type SearchOptions } from "../search";
import type { RenderedImage } from "../thumbnail/renderThumbnail";
import type { FormatLocale } from "../xlsx/numberFormat";
import { CoreError, type CoreWarning } from "./errors";
import { assertNoWarnings, canEmbedAnnotations as canEmbed, hostPdfRequest } from "./export";
import { loadPdf, type LoadedPdf, type PdfOpener } from "./loadPdf";
import {
  layerDefaults,
  layersOf,
  readEmbeddedFiles,
  readOutline,
  readPageText,
  type OutlineNode,
  type PageText,
  type PdfEmbeddedFile,
} from "./pdfExtras";
import { detectOffice } from "./office/detect";
import type { OfficeFormat } from "./office/types";
import type { OfficeLimits } from "./office/zip";
import { quadsForRange } from "./textGeometry";
import { nodeTextLayerMetrics } from "./textLayerMetrics";
import { mergeXfdf, readXfdf, writeXfdf, xfdfMayDuplicate } from "./xfdf";

/** Default for `maxPixels`: about 400 MB while decoding, as for `renderThumbnail`. */
const MAX_PIXELS = 100_000_000;

const fonts = nodeFontProvider();

/** Opens an Office file; see `openOffice` in `office/document.ts`. */
type OfficeReader = (
  bytes: Uint8Array,
  format: OfficeFormat,
  options: OpenDocumentOptions,
) => CoreDocument;

// The Office reader registers itself: `OfficeDocument extends CoreDocument`, so this module
// cannot import it without an import cycle (and a dynamic import would warn in the build, as the
// core entry imports it statically).
let officeReader: OfficeReader | null = null;

/**
 * @internal Called once by `office/document.ts` when it loads.
 *
 * @param reader - Opens an Office file.
 */
export function registerOfficeReader(reader: OfficeReader): void {
  officeReader = reader;
}

/** Options for {@link openDocument}. */
export interface OpenDocumentOptions {
  /** File name; used for the model, the export's metadata and the image format of `exportImage`. */
  name?: string;
  /** Password of an encrypted PDF. */
  password?: string;
  /**
   * XFDF the host stored next to the file, applied after opening (as the viewer's `xfdf` prop).
   * A host-data path: its signatures are the user's and are accepted. Never pass XFDF an agent
   * wrote here; apply that with `applyXfdf`, which refuses new signatures.
   */
  xfdf?: string;
  /** Largest image decoded, in pixels (width × height). Default 100 000 000. */
  maxPixels?: number;
  /** Limits for Office files (DOCX, PPTX, XLSX); each defaults to `DEFAULT_OFFICE_LIMITS`. */
  officeLimits?: Partial<OfficeLimits>;
  /**
   * Reader locale for XLSX values: number formats and TRUE/FALSE as the viewer shows them in this
   * UI language. Default `en-US`.
   */
  locale?: FormatLocale;
}

/** Result of applying XFDF. */
export interface XfdfApplied {
  model: DocumentModel;
  /** Notes about skipped or repaired content; the import continued. */
  warnings: string[];
  /** Names listed in `<delete>` commands. */
  deletedIds: string[];
  /**
   * No warnings, and writing the annotations into the opened PDF cannot duplicate one (the
   * viewer's `hostXfdfImported()`): a host may then switch from XFDF to an embedded save.
   */
  exact: boolean;
}

/** Default cap of {@link CoreDocument.search}: enough for any review, bounded for a server. */
export const DEFAULT_MAX_MATCHES = 10_000;

/** Options of {@link CoreDocument.search}. */
export interface CoreSearchOptions extends Partial<SearchOptions> {
  /** Stop after this many matches (a positive integer); default {@link DEFAULT_MAX_MATCHES}. */
  maxMatches?: number;
}

/** Result of {@link CoreDocument.search}; plain data, so it can be sent as JSON as is. */
export interface CoreSearchResult {
  /** The first `maxMatches` matches in page order. */
  matches: CoreSearchMatch[];
  /** The document has more matches than `maxMatches`; narrow the term or raise the cap. */
  truncated: boolean;
}

/** A search hit with its context and position. */
export interface CoreSearchMatch extends SearchMatch {
  /** Id of the page in the model searched. */
  pageId: string;
  /** Text before the hit, the hit and text after, whitespace squashed. */
  excerpt: { before: string; hit: string; after: string };
  /** Quads of the hit, for `create.textMarkup` (see {@link quadsForRange}). */
  quadPoints: number[];
}

const pageSourceKey = (page: PageRef) =>
  page.source.kind === "pdf"
    ? `${page.source.sourceKey}#${page.source.index}`
    : page.source.kind === "image"
      ? page.source.sourceKey
      : "blank";

/**
 * A document opened in Node.js. It holds the file bytes and pdf.js documents; the editable state
 * is the plain {@link DocumentModel}: change it with `mutations` and pass it to the export
 * functions with this document. Call {@link close} when done.
 */
export class CoreDocument {
  /** `pdf`, `image`, or `office` for an {@link OfficeDocument} (read-only, see there). */
  readonly kind: DocumentModel["kind"] | "office";
  readonly #model: DocumentModel;
  /** Table of contents of the first PDF. */
  readonly outline: OutlineNode[];
  /** Files embedded in the first PDF, with their bytes. */
  readonly attachments: PdfEmbeddedFile[];
  /** Layers of the PDF sources (`DocumentModel.layerVisibility` switches them). */
  readonly layers: SourceLayers[];
  /** Digital signature fields of the first PDF, signed or not. Not verified. */
  readonly signatureFields: SignatureInfo[];
  /** Recoverable problems while opening. */
  readonly warnings: CoreWarning[];
  /** Result of the `xfdf` option, or null without it. */
  readonly xfdf: Omit<XfdfApplied, "model"> | null;

  readonly #sources: Map<string, SourceFile>;
  readonly #pdfDocs: Map<string, PDFDocumentProxy>;
  readonly #sourcedIds: ReadonlySet<string>;
  readonly #foreignIds: ReadonlySet<string>;
  readonly #textCache = new Map<string, Promise<PageText>>();
  readonly maxPixels: number;
  #closed = false;

  /** @internal Use {@link openDocument}. */
  constructor(init: {
    model: DocumentModel;
    sources: Map<string, SourceFile>;
    pdfDocs: Map<string, PDFDocumentProxy>;
    sourcedIds: ReadonlySet<string>;
    foreignIds: ReadonlySet<string>;
    outline: OutlineNode[];
    attachments: PdfEmbeddedFile[];
    layers: SourceLayers[];
    signatureFields: SignatureInfo[];
    warnings: CoreWarning[];
    xfdf: Omit<XfdfApplied, "model"> | null;
    maxPixels: number;
  }) {
    this.kind = init.model.kind;
    this.#model = init.model;
    this.outline = init.outline;
    this.attachments = init.attachments;
    this.layers = init.layers;
    this.signatureFields = init.signatureFields;
    this.warnings = init.warnings;
    this.xfdf = init.xfdf;
    this.maxPixels = init.maxPixels;
    this.#sources = init.sources;
    this.#pdfDocs = init.pdfDocs;
    this.#sourcedIds = init.sourcedIds;
    this.#foreignIds = init.foreignIds;
  }

  /** The document as opened (with the `xfdf` option applied). */
  get model(): DocumentModel {
    return this.#model;
  }

  /** File bytes the model references, by source key (for `buildPdf`). */
  get sources(): SourceRegistry {
    return this.#sources;
  }

  /** The first opened source (the file a host stores). */
  get firstSource(): SourceFile {
    return this.#sources.values().next().value as SourceFile;
  }

  /** Model ids of the annotations loaded from the opened PDF (XFDF `<delete>` records). */
  get sourcedIds(): ReadonlySet<string> {
    return this.#sourcedIds;
  }

  /** Model ids of imported annotations with detail the writer cannot reproduce (D-5). */
  get foreignIds(): ReadonlySet<string> {
    return this.#foreignIds;
  }

  /** Whether {@link close} was called. */
  get closed(): boolean {
    return this.#closed;
  }

  /** @internal Registers file bytes a model will reference. */
  addSource(source: SourceFile, pdf?: PDFDocumentProxy): void {
    this.#open();
    this.#sources.set(source.key, source);
    if (pdf) this.#pdfDocs.set(source.key, pdf);
  }

  #open(): void {
    if (this.#closed) throw new CoreError("CLOSED", "The document was closed");
  }

  #page(page: number | PageRef, model: DocumentModel): PageRef {
    if (typeof page !== "number") return page;
    const ref = model.pages[page];
    if (!ref) {
      throw new CoreError(
        "PAGE_OUT_OF_RANGE",
        `Page index ${page} is outside the document (${model.pages.length} pages)`,
      );
    }
    return ref;
  }

  /**
   * Plain text of a page, with the position of each text item. Image and blank pages have none
   * (no OCR).
   *
   * @param page - Zero-based index into `model.pages`, or the page itself.
   * @param model - The state the index refers to; default the opened model.
   * @returns The text.
   * @throws {CoreError} `PAGE_OUT_OF_RANGE`, `CLOSED`.
   */
  pageText(page: number | PageRef, model: DocumentModel = this.model): Promise<PageText> {
    let ref: PageRef;
    try {
      this.#open();
      ref = this.#page(page, model);
    } catch (error) {
      return Promise.reject(error);
    }
    const key = pageSourceKey(ref);
    let cached = this.#textCache.get(key);
    if (!cached) {
      const doc = ref.source.kind === "pdf" ? this.#pdfDocs.get(ref.source.sourceKey) : undefined;
      cached =
        doc && ref.source.kind === "pdf"
          ? Promise.all([doc.getPage(ref.source.index + 1), textLayerMetrics()]).then(
              ([p, layout]) => readPageText(p, { glyphOffsets: true, layout }),
            )
          : Promise.resolve({ text: "", itemStarts: [], items: [] });
      this.#textCache.set(key, cached);
    }
    return cached;
  }

  /**
   * Searches the text of every page, like the viewer's search. Works the same for every kind; image
   * and blank pages have no text (no OCR).
   *
   * @param term - Search term; whitespace matches any run of whitespace.
   * @param options - Case and whole-word matching (default neither) and `maxMatches` (default
   *   {@link DEFAULT_MAX_MATCHES}).
   * @param model - The state whose pages are searched; default the opened model.
   * @returns The first `maxMatches` matches in page order, with excerpt and quads; `truncated` when
   *   the document has more.
   * @throws {RangeError} When `maxMatches` is not a positive integer.
   */
  async search(
    term: string,
    options: CoreSearchOptions = {},
    model: DocumentModel = this.model,
  ): Promise<CoreSearchResult> {
    const { caseSensitive = false, wholeWord = false, maxMatches = DEFAULT_MAX_MATCHES } = options;
    if (!Number.isInteger(maxMatches) || maxMatches < 1)
      throw new RangeError(`maxMatches must be a positive integer, got ${maxMatches}`);
    const texts = await Promise.all(model.pages.map((p) => this.pageText(p)));
    const found = findMatches(
      texts.map((t) => t.text),
      term,
      { caseSensitive, wholeWord },
      maxMatches + 1,
    );
    const truncated = found.length > maxMatches;
    const matches = found.slice(0, maxMatches).map((m) => ({
      ...m,
      pageId: model.pages[m.pageIndex].id,
      excerpt: excerpt(texts[m.pageIndex].text, m),
      quadPoints: quadsForRange(texts[m.pageIndex], m.start, m.end),
    }));
    return { matches, truncated };
  }

  /**
   * Quads of a range of a page's text, for text markup.
   *
   * @param page - Zero-based index into `model.pages`, or the page.
   * @param start - Start offset in the page text.
   * @param end - End offset (exclusive).
   * @param model - The state the index refers to; default the opened model.
   * @returns 8 numbers per quad; empty when the range covers no text.
   */
  async textQuads(
    page: number | PageRef,
    start: number,
    end: number,
    model: DocumentModel = this.model,
  ): Promise<number[]> {
    return quadsForRange(await this.pageText(page, model), start, end);
  }

  /** Releases the pdf.js documents. The document cannot be used afterwards. */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await Promise.all([...this.#pdfDocs.values()].map((doc) => closePdfNode(doc)));
    this.#pdfDocs.clear();
    this.#textCache.clear();
  }
}

/** pdf.js in Node.js with the document's image limit. */
function nodeOpener(maxPixels: number): PdfOpener {
  return {
    open: (bytes, password) => openPdfNode(bytes, password, maxPixels),
    close: closePdfNode,
  };
}

let layoutMetrics: ReturnType<typeof nodeTextLayerMetrics> | undefined;
/** The text layer's font metrics, measured once per process. */
function textLayerMetrics(): ReturnType<typeof nodeTextLayerMetrics> {
  layoutMetrics ??= nodeTextLayerMetrics();
  return layoutMetrics;
}

async function imageDecoder(): Promise<typeof import("../thumbnail/renderThumbnail")> {
  try {
    return await import("../thumbnail/renderThumbnail");
  } catch (error) {
    throw new CoreError(
      "CANVAS_MISSING",
      `Images need the optional dependency @napi-rs/canvas: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function imageSource(
  bytes: Uint8Array,
  name: string,
  maxPixels: number,
): Promise<{ source: SourceFile; page: PageRef }> {
  const format = detectImageFormat(bytes);
  if (!format) throw new CoreError("UNSUPPORTED_FILE", `${name} is not a PDF or a supported image`);
  const { decodeImageForPdf } = await imageDecoder();
  const image = await decodeImageForPdf(bytes, maxPixels);
  if (!image) throw new ImageDecodeError(format);
  const key = createId();
  return {
    source: {
      key,
      kind: "image",
      name,
      mimeType: image.mimeType,
      bytes: image.bytes,
      importedIds: [],
    },
    page: {
      id: createId(),
      source: { kind: "image", sourceKey: key },
      width: image.width,
      height: image.height,
      baseRotation: 0,
      rotation: 0,
    },
  };
}

async function settle<T>(
  warnings: CoreWarning[],
  code: string,
  message: string,
  read: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    warnings.push({ code, message, cause: error });
    return fallback;
  }
}

async function readLayers(pdf: PDFDocumentProxy, source: SourceFile): Promise<SourceLayers | null> {
  const config = await pdf.getOptionalContentConfig();
  return layersOf(source.key, source.name, config, layerDefaults(config));
}

/**
 * Opens a PDF or an image in Node.js, as the viewer opens it: pages, annotations, form fields and
 * values, attachments, layers, outline and signature fields. The kind is read from the content.
 * A DOCX, PPTX or XLSX file opens read-only as an {@link OfficeDocument} (`kind` `office`).
 *
 * Runs on the calling thread; a crafted file can keep it busy for long. Servers that take files
 * from users should call it in a worker thread or child process with a timeout.
 *
 * @param bytes - File contents.
 * @param options - Name, password, stored XFDF and the image limit.
 * @returns The opened document.
 * @throws {PdfPasswordError} When a PDF needs a password or the given one is wrong.
 * @throws {CoreError} `UNSUPPORTED_FILE` for other files, `CANVAS_MISSING` for an image without
 *   `@napi-rs/canvas`; for Office files `LIMIT_EXCEEDED`, `DAMAGED_FILE` and `READ_ONLY` (with
 *   `xfdf`).
 * @throws {ImageDecodeError} For images that cannot be decoded here (HEIC, CMYK TIFF).
 * @throws {ThumbnailTooLargeError} For images larger than `maxPixels`.
 * @throws {XfdfParseError} When `xfdf` is not well-formed.
 * @example
 * const doc = await openDocument(bytes, { name: "contract.pdf", xfdf });
 * const text = (await doc.pageText(0)).text;
 */
export async function openDocument(
  bytes: Uint8Array,
  options: OpenDocumentOptions = {},
): Promise<CoreDocument> {
  const name = options.name ?? "document";
  const office = detectOffice(bytes);
  if (office) {
    if (!officeReader) {
      throw new Error("The Office reader is not loaded: import openDocument from the core entry");
    }
    return officeReader(bytes, office, options);
  }
  const maxPixels = options.maxPixels ?? MAX_PIXELS;
  const kind = detectFileKind(bytes, "");
  const warnings: CoreWarning[] = [];
  const sources = new Map<string, SourceFile>();
  const pdfDocs = new Map<string, PDFDocumentProxy>();
  let doc: CoreDocument;
  if (kind === "pdf") {
    const loaded: LoadedPdf = await loadPdf({ bytes, name }, nodeOpener(maxPixels), {
      password: options.password,
    });
    warnings.push(...loaded.warnings);
    const { source, display, content } = loaded;
    sources.set(source.key, source);
    pdfDocs.set(source.key, display);
    const outline = await settle(
      warnings,
      "OUTLINE",
      "reading the outline failed",
      () => readOutline(display),
      [],
    );
    const attachments = await settle(
      warnings,
      "ATTACHMENTS",
      "reading attachments failed",
      () => readEmbeddedFiles(display, source.key, loaded.pageFiles),
      [],
    );
    const layers = await settle(
      warnings,
      "LAYERS",
      "reading layers failed",
      () => readLayers(display, source),
      null,
    );
    const signatureFields = await settle(
      warnings,
      "SIGNATURE_FIELDS",
      "reading signature fields failed",
      () => readSignatureInfo(source.bytes, source.password),
      [],
    );
    doc = new CoreDocument({
      model: {
        kind: "pdf",
        name,
        pages: content.pages,
        annotations: content.annotations,
        fields: content.fields,
        formValues: content.formValues,
        bookmarks: [],
        attachments: [],
        layerVisibility: {},
      },
      sources,
      pdfDocs,
      sourcedIds: new Set(content.annotations.filter((a) => a.sourceId).map((a) => a.id)),
      foreignIds: new Set(loaded.foreignIds),
      outline,
      attachments,
      layers: layers ? [layers] : [],
      signatureFields,
      warnings,
      xfdf: null,
      maxPixels,
    });
  } else if (kind === "image") {
    const { source, page } = await imageSource(bytes, name, maxPixels);
    sources.set(source.key, source);
    doc = new CoreDocument({
      model: {
        kind: "image",
        name,
        pages: [page],
        annotations: [],
        fields: [],
        formValues: {},
        bookmarks: [],
        attachments: [],
        layerVisibility: {},
      },
      sources,
      pdfDocs,
      sourcedIds: new Set(),
      foreignIds: new Set(),
      outline: [],
      attachments: [],
      layers: [],
      signatureFields: [],
      warnings,
      xfdf: null,
      maxPixels,
    });
  } else {
    throw new CoreError("UNSUPPORTED_FILE", `${name} is not a PDF or a supported image`);
  }
  if (options.xfdf === undefined || options.xfdf.trim() === "") return doc;
  try {
    // The host's stored XFDF: the user's own signatures (ADR 0018).
    const { model, ...xfdf } = applyXfdf(doc, doc.model, options.xfdf, {
      allowNewSignatures: true,
    });
    return new CoreDocument({
      model,
      sources,
      pdfDocs,
      sourcedIds: doc.sourcedIds,
      foreignIds: doc.foreignIds,
      outline: doc.outline,
      attachments: doc.attachments,
      layers: doc.layers,
      signatureFields: doc.signatureFields,
      warnings,
      xfdf,
      maxPixels,
    });
  } catch (error) {
    await doc.close();
    throw error;
  }
}

/** Options for {@link applyXfdf}. */
export interface ApplyXfdfOptions {
  /**
   * Accept handwritten signatures and signing lines the model does not have yet. Pass it only for
   * XFDF the host stored for a user (as `openDocument({ xfdf })` does), never for XFDF an agent
   * wrote.
   */
  allowNewSignatures?: boolean;
}

/**
 * Applies XFDF to a model: annotations with a known name replace the existing ones, `<delete>`
 * removes, field values are set; stamps the PDF already shows drawn are skipped. Same logic as
 * the viewer's XFDF import.
 *
 * By default a signature stamp or signing line that the model does not already have is refused,
 * and so is an existing signature re-sent without its flag or signing line (owner decision: agents
 * cannot create or alter handwritten signatures); re-applying XFDF with the signatures the model
 * has works, and `<delete>` removes one.
 *
 * @param doc - The opened document.
 * @param model - Current state.
 * @param xml - XFDF text.
 * @param options - `allowNewSignatures` for host-stored data.
 * @returns The new model, warnings and whether the import was exact.
 * @throws {XfdfParseError} When `xml` is empty or not well-formed.
 * @throws {CoreError} `SIGNATURE_NOT_ALLOWED` for a new, unflagged or changed signature or signing
 *   line without `allowNewSignatures`; `model` is unchanged.
 */
export function applyXfdf(
  doc: CoreDocument,
  model: DocumentModel,
  xml: string,
  options: ApplyXfdfOptions = {},
): XfdfApplied {
  const imported = readXfdf(model, xml, doc.firstSource.burned);
  return {
    model: mergeXfdf(model, imported, options),
    warnings: imported.warnings,
    deletedIds: imported.deletedIds,
    exact: imported.warnings.length === 0 && !xfdfMayDuplicate(imported, doc.firstSource),
  };
}

/**
 * Serializes a model's annotations and field values as XFDF in the format the viewer writes, with
 * a `<delete>` record for every annotation of the opened PDF that is gone.
 *
 * @param doc - The opened document.
 * @param model - Current state.
 * @param options - `withoutStamps` leaves out stamps and signatures without replies (they were
 *   burned into the file, LC9).
 * @returns XFDF text.
 */
export function toXfdf(
  doc: CoreDocument,
  model: DocumentModel,
  options: { withoutStamps?: boolean } = {},
): string {
  return writeXfdf(model, doc.sourcedIds, !!options.withoutStamps);
}

/** Options for {@link exportPdf}. Defaults give the viewer's host save (`exportAnnotatedPdf()`). */
export interface ExportPdfOptions {
  /**
   * `embed` (default): editable annotations in the PDF; `flatten`: drawn into the pages;
   * `burnStamps`: stamps and signatures without replies drawn, the rest embedded; `exclude`: left out.
   */
  annotations?: "embed" | "flatten" | "burnStamps" | "exclude";
  /** Zero-based indices into `model.pages`, in output order; default all. */
  pages?: number[];
  /** Default `1.7`; PDF/A variants convert the file. */
  version?: PdfVersion;
  /** Draws form fields into the pages. Default false. */
  flattenForms?: boolean;
  /**
   * Encrypts the output. Default none. An encrypted PDF always keeps its own protection (the
   * password it was opened with and its permissions); a different `protection` for it throws
   * `CoreError` `PROTECTION_LOCKED`, as the viewer's export dialog refuses it.
   */
  protection?: PdfProtection | null;
  /** Info and XMP title; default keeps the source's. */
  title?: string;
  /** Info and XMP author; default keeps the source's. */
  author?: string;
  /** `asOpened` (default): the file's own layer state, as the host save; `model`: `model.layerVisibility`. */
  layers?: "asOpened" | "model";
  /** Rejects on any export warning (default true), as the host save does. */
  strict?: boolean;
}

/**
 * Exports a model as a PDF. With the defaults this is the viewer's host save
 * (`exportAnnotatedPdf()`): every page, annotations embedded, form fields kept, the source's title
 * and author, the layer state as opened, rejected on any warning. The options add the export
 * dialog's choices.
 *
 * @param doc - The opened document.
 * @param model - State to export.
 * @param options - See {@link ExportPdfOptions}.
 * @returns PDF bytes and the warnings of a non-strict export.
 * @throws {CoreError} `EXPORT_WARNINGS` in strict mode; `PROTECTION_LOCKED` for a different
 *   `protection` on an encrypted PDF.
 * @throws {ExportError} For invalid options (e.g. PDF/A with protection).
 */
export async function exportPdf(
  doc: CoreDocument,
  model: DocumentModel,
  options: ExportPdfOptions = {},
): Promise<{ bytes: Uint8Array; warnings: ExportWarning[] }> {
  const annotations = options.annotations ?? "embed";
  const request = hostPdfRequest(
    model,
    doc.firstSource,
    annotations === "embed" || annotations === "exclude" ? "include" : annotations,
    options.protection ?? null,
  );
  const result = await buildPdf(
    options.layers === "model"
      ? { ...request.model, layerVisibility: model.layerVisibility }
      : request.model,
    doc.sources,
    {
      ...request.options,
      ...(annotations === "exclude" && { annotations: "exclude" }),
      ...(options.pages && { pageIndices: options.pages }),
      ...(options.version && { version: options.version }),
      ...(options.flattenForms !== undefined && { flattenForms: options.flattenForms }),
      ...(options.title !== undefined && { title: options.title }),
      ...(options.author !== undefined && { author: options.author }),
    },
    fonts,
  );
  if (options.strict ?? true) assertNoWarnings(result.warnings);
  return result;
}

/**
 * The viewer's `exportBurnedIn()` and flattened save for an image: the image with its stamps
 * (`burnStamps`) or all annotations (`flatten`) drawn, as PNG, or JPEG for `.jpg`/`.jpeg`/`.jfif`
 * names, at its own pixel size. Transparent pixels become white.
 *
 * @param doc - An opened image.
 * @param model - State to export.
 * @param options - What to draw; default `burnStamps`.
 * @returns The image.
 * @throws {CoreError} `WRONG_KIND` for a PDF, `EXPORT_WARNINGS`, `CANVAS_MISSING`.
 */
export async function exportImage(
  doc: CoreDocument,
  model: DocumentModel,
  options: { annotations?: "flatten" | "burnStamps" } = {},
): Promise<RenderedImage> {
  if (model.kind !== "image") throw new CoreError("WRONG_KIND", "Only images export as an image");
  const request = hostPdfRequest(model, doc.firstSource, options.annotations ?? "burnStamps", null);
  const { bytes, warnings } = await buildPdf(request.model, doc.sources, request.options, fonts);
  assertNoWarnings(warnings);
  const { renderPdfPage } = await imageDecoder();
  // Image pages are created one point per pixel, so scale 1 gives the native size.
  return renderPdfPage(bytes, 1, {
    maxSize: 0,
    scale: 1,
    quality: 0.92,
    maxPixels: doc.maxPixels,
    mimeType: /\.(jpe?g|jfif)$/i.test(model.name) ? "image/jpeg" : "image/png",
  });
}

/**
 * Whether {@link exportPdf} with the defaults can replace the opened file without losing anything
 * (the viewer's `canEmbedAnnotations()`): a PDF without password or encryption and without signed
 * signatures, its pages unchanged, its annotation ids stable, no annotation with foreign detail.
 *
 * @param doc - The opened document.
 * @param model - Current state.
 * @returns True when the host may store the embedded PDF instead of XFDF.
 */
export function canEmbedAnnotations(doc: CoreDocument, model: DocumentModel): Promise<boolean> {
  const source = doc.firstSource;
  return canEmbed({
    model,
    source,
    foreignIds: doc.foreignIds,
    pageCount: doc.model.kind === "pdf" ? countSourcePages(doc.model, source.key) : undefined,
  });
}

function countSourcePages(model: DocumentModel, key: string): number {
  return model.pages.filter((p) => p.source.kind === "pdf" && p.source.sourceKey === key).length;
}

/** Options for {@link renderPage}. */
export interface RenderPageOptions {
  /** Longest side in pixels. Default 1600. */
  maxSize?: number;
  /** Default `jpeg`. */
  format?: "jpeg" | "png";
  /** JPEG quality 0..1. Default 0.8. */
  quality?: number;
}

/**
 * Renders one page as an image with the model's annotations and form values drawn, e.g. for a
 * vision model. The page is exported in memory with everything flattened, then rendered. Layer
 * visibility follows `model.layerVisibility`.
 *
 * Same limits and untrusted-input rule as `renderThumbnail`: run it in a worker thread or child
 * process with a timeout on files from users.
 *
 * @param doc - The opened document.
 * @param model - State to draw.
 * @param index - Zero-based index into `model.pages`.
 * @param options - Size and format.
 * @returns The image and the export's warnings.
 * @throws {CoreError} `PAGE_OUT_OF_RANGE`, `CANVAS_MISSING`, `CLOSED`.
 */
export async function renderPage(
  doc: CoreDocument,
  model: DocumentModel,
  index: number,
  options: RenderPageOptions = {},
): Promise<RenderedImage & { warnings: ExportWarning[] }> {
  if (doc.closed) throw new CoreError("CLOSED", "The document was closed");
  if (!Number.isInteger(index) || index < 0 || index >= model.pages.length) {
    throw new CoreError(
      "PAGE_OUT_OF_RANGE",
      `Page index ${index} is outside the document (${model.pages.length} pages)`,
    );
  }
  const { bytes, warnings } = await buildPdf(
    model,
    doc.sources,
    {
      version: "1.7",
      pageIndices: [index],
      annotations: "flatten",
      flattenForms: true,
      protection: null,
      title: "",
      author: "",
    },
    fonts,
  );
  const { renderPdfPage } = await imageDecoder();
  const image = await renderPdfPage(bytes, 1, {
    maxSize: options.maxSize ?? 1600,
    quality: options.quality ?? 0.8,
    maxPixels: doc.maxPixels,
    mimeType: options.format === "png" ? "image/png" : "image/jpeg",
  });
  return { ...image, warnings };
}

/**
 * Inserts the pages of a PDF or an image, with their annotations and form fields, as the viewer's
 * "Insert pages" does. The file's bytes are registered with `doc`.
 *
 * A host-data path: signatures in the file are kept as they are. Pass only files the host stores
 * for a user; for a file an agent produced, check `diff(model, result).annotations.added` for
 * `isSignature` before using the result.
 *
 * @param doc - The opened document.
 * @param model - Current state.
 * @param bytes - PDF or image file.
 * @param index - Position, 0..pages.length.
 * @param options - Name and password of the inserted file.
 * @returns The new model. A structural change (see `diff().structural`).
 * @throws {PdfPasswordError}, {CoreError} `UNSUPPORTED_FILE`, {ImageDecodeError}.
 */
export async function insertFile(
  doc: CoreDocument,
  model: DocumentModel,
  bytes: Uint8Array,
  index: number,
  options: { name?: string; password?: string } = {},
): Promise<DocumentModel> {
  const name = options.name ?? "inserted";
  const kind = detectFileKind(bytes, "");
  if (kind === "pdf") {
    const taken = new Set([...model.annotations, ...model.fields].map((x) => x.id));
    const loaded = await loadPdf({ bytes, name }, nodeOpener(doc.maxPixels), {
      password: options.password,
      existingIds: taken,
    });
    doc.addSource(loaded.source, loaded.display);
    return insertPages(model, index, loaded.content);
  }
  if (kind !== "image")
    throw new CoreError("UNSUPPORTED_FILE", `${name} is not a PDF or a supported image`);
  const { source, page } = await imageSource(bytes, name, doc.maxPixels);
  doc.addSource(source);
  return insertPages(model, index, { pages: [page], annotations: [], fields: [], formValues: {} });
}

/**
 * Attaches a file to the document, as the viewer's "Add attachment" does. Its bytes are
 * registered with `doc`.
 *
 * @param doc - The opened document.
 * @param model - Current state.
 * @param file - Name, bytes, MIME type, description and PDF/A-3 relationship (default Supplement).
 * @returns The new model. A structural change.
 */
export function attachFile(
  doc: CoreDocument,
  model: DocumentModel,
  file: {
    name: string;
    bytes: Uint8Array;
    mimeType?: string;
    description?: string;
    relationship?: AttachmentRelationship;
    now?: Date | string;
  },
): DocumentModel {
  const key = createId();
  const mimeType = file.mimeType || "application/octet-stream";
  doc.addSource({
    key,
    kind: "file",
    name: file.name,
    mimeType,
    bytes: file.bytes,
    importedIds: [],
  });
  const createdAt =
    file.now === undefined
      ? new Date().toISOString()
      : typeof file.now === "string"
        ? file.now
        : file.now.toISOString();
  return addAttachment(model, {
    id: createId(),
    name: file.name,
    mimeType,
    description: file.description ?? "",
    relationship: file.relationship ?? "Supplement",
    sourceKey: key,
    createdAt,
  });
}

/** A signing line read back into its parts. */
export interface ParsedSigningLine {
  /** The line as stored on the signature. */
  raw: string;
  /** Signer's display name; null when the line does not have the viewer's format. */
  name: string | null;
  /** Signer's host user id; null when the line does not have the viewer's format. */
  userId: string | null;
  /** Signing time in UTC, ISO 8601 (minute precision); null when not in the viewer's format or not a real date. */
  time: string | null;
}

/** A handwritten signature placed on a page (a stamp with `isSignature`). */
export interface HandwrittenSignature {
  /** Annotation id. */
  id: string;
  /** Zero-based index of its page in the model. */
  pageIndex: number;
  page: PageRef;
  /** Box in PDF user space of the page. */
  rect: PdfRect;
  author: string;
  authorId: string | null;
  createdAt: string;
  modifiedAt: string;
  /**
   * How the signature is stored: `"image"` for an uploaded picture and for a typed name (the viewer
   * stores typed signatures as images, so they are reported as `"image"`), `"ink"` for a drawn
   * line. Signatures drawn, typed or uploaded in the viewer are `"ink"` or `"image"`. A signature
   * placed from a signatures library (an imported file or host storage) keeps that entry's
   * appearance, which can be `"text"`; so can a stamp in a model the host passes.
   */
  appearance: StampAppearance["kind"];
  signingLine: ParsedSigningLine | null;
  /** PNG of the signature alone as drawn (with its signing line), cropped to its box; null with `images: false`. */
  image: RenderedImage | null;
}

/** What {@link signatures} reports. */
export interface DocumentSignatures {
  /** A digital signature field is signed or a handwritten signature is placed. */
  signed: boolean;
  /**
   * Digital signature fields of the first PDF (`CoreDocument.signatureFields`). Metadata only:
   * the signatures are **not verified** (no certificate or integrity check).
   */
  digital: SignatureInfo[];
  /** Handwritten signatures in `model`, in stacking order. */
  handwritten: HandwrittenSignature[];
}

/** Options for {@link signatures}. */
export interface SignaturesOptions {
  /** Render a PNG of each handwritten signature. Default true; needs `@napi-rs/canvas`. */
  images?: boolean;
  /** Longest side of each PNG in pixels. Default 600. */
  maxSize?: number;
}

function readSigningLine(raw: string): ParsedSigningLine {
  return { raw, ...parseSigningLine(raw) };
}

/**
 * Whether a document is signed, and the signatures on it. Read-only: creating signatures stays
 * the user's act in the viewer (ADR 0018).
 *
 * Typed signatures are stored, and therefore reported, as images: signatures drawn, typed or
 * uploaded in the viewer have `appearance` `"ink"` or `"image"`. One placed from a signatures
 * library keeps that entry's appearance, which can be `"text"`.
 *
 * A signature burned into the page (flattened, or "Burn in stamps") is page content, no longer an
 * annotation, and is not reported.
 *
 * @param doc - The opened document.
 * @param model - Current state.
 * @param options - `images: false` skips the PNGs; `maxSize` of each PNG.
 * @returns `signed`, the digital signature fields (not verified) and the handwritten signatures.
 * @throws {CoreError} `CLOSED`; `CANVAS_MISSING` for images without `@napi-rs/canvas`.
 * @example
 * const { signed, handwritten } = await signatures(doc, doc.model);
 */
export async function signatures(
  doc: CoreDocument,
  model: DocumentModel,
  options: SignaturesOptions = {},
): Promise<DocumentSignatures> {
  if (doc.closed) throw new CoreError("CLOSED", "The document was closed");
  if (doc.kind === "office") {
    // The core reads no Office signatures; "not signed" would be a claim it cannot make.
    throw new CoreError(
      "READ_ONLY",
      "Office documents are read-only, as in the viewer: signatures are not available",
    );
  }
  const stamps = model.annotations.filter(
    (a): a is StampAnnotation => a.type === "stamp" && a.isSignature,
  );
  const handwritten: HandwrittenSignature[] = [];
  for (const stamp of stamps) {
    const pageIndex = model.pages.findIndex((p) => p.id === stamp.pageId);
    if (pageIndex < 0) continue;
    handwritten.push({
      id: stamp.id,
      pageIndex,
      page: model.pages[pageIndex],
      rect: stamp.rect,
      author: stamp.author,
      authorId: stamp.authorId ?? null,
      createdAt: stamp.createdAt,
      modifiedAt: stamp.modifiedAt,
      appearance: stamp.appearance.kind,
      signingLine: stamp.signingLine ? readSigningLine(stamp.signingLine) : null,
      image:
        options.images === false
          ? null
          : await signatureImage(doc, model, stamp, options.maxSize ?? 600),
    });
  }
  const digital = [...doc.signatureFields];
  return {
    signed: digital.some((s) => s.signed) || handwritten.length > 0,
    digital,
    handwritten,
  };
}

/** Draws one stamp alone on a blank page the size of its box (the export's drawing) and renders it. */
async function signatureImage(
  doc: CoreDocument,
  model: DocumentModel,
  stamp: StampAnnotation,
  maxSize: number,
): Promise<RenderedImage> {
  const [x1, y1, x2, y2] = stamp.rect;
  const left = Math.min(x1, x2);
  const bottom = Math.min(y1, y2);
  const page: PageRef = {
    id: createId(),
    source: { kind: "blank" },
    width: Math.max(1, Math.abs(x2 - x1)),
    height: Math.max(1, Math.abs(y2 - y1)),
    baseRotation: 0,
    rotation: 0,
  };
  const alone: DocumentModel = {
    ...model,
    pages: [page],
    annotations: [{ ...translateAnnotation(stamp, -left, -bottom), pageId: page.id, replies: [] }],
    fields: [],
    formValues: {},
    bookmarks: [],
    attachments: [],
    layerVisibility: {},
  };
  const { bytes } = await buildPdf(
    alone,
    doc.sources,
    {
      version: "1.7",
      pageIndices: [0],
      annotations: "flatten",
      flattenForms: true,
      protection: null,
      title: "",
      author: "",
    },
    fonts,
  );
  const { renderPdfPage } = await imageDecoder();
  return renderPdfPage(bytes, 1, {
    maxSize,
    quality: 1,
    maxPixels: doc.maxPixels,
    mimeType: "image/png",
  });
}
