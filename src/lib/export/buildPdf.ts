import {
  PDFArray,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFDict,
  type PDFObjectCopier,
} from "@cantoo/pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { DocumentModel, PdfExportOptions, SourceRegistry } from "../model/types";
import { writeAnnotations } from "./annotationWriter";
import { assemblePages } from "./assemble";
import { addUserAttachments } from "./attachments";
import { indexPages, pdfaPartOf, type ExportContext } from "./exportContext";
import { flattenPage, isMarkup, removeAnnotations, type FlattenFilter } from "./flatten";
import { FontRegistry } from "./fontRegistry";
import { writeLayerState } from "./layers";
import { updateForm } from "./forms";
import { mergeDefaultResources, pruneFields, registerWidgetFields } from "./formTree";
import { dropPdfAClaim, usesObjectStreams, writeHeader, writeInfo } from "./metadata";
import { addBookmarks, pruneDestinations } from "./outline";
import { applyPdfA } from "./pdfa";
import { protectDocument } from "./protect";
import { loadPdfSources, primarySourceKey } from "./sources";
import { flattenedRefs, stripImported } from "./strip";
import { ExportError, type ExportWarning, type FontProvider } from "./types";
import { keptWidgetRefs, placeImportedWidgets, widgetsOnPages } from "./widgets";
import { asArray, asDict, refsOf } from "./pdfObjects";

/** Output of {@link buildPdf}. */
export interface BuildPdfResult {
  bytes: Uint8Array;
  /** Recoverable problems; the file was written anyway. */
  warnings: ExportWarning[];
}

/**
 * Builds the output PDF from the document model.
 *
 * The first PDF source is edited in place so its catalog (form, outline, attachments, metadata)
 * survives; other PDFs contribute copied pages. Imported annotations and widgets are replaced by
 * their model versions, pages are arranged and rotated as selected, form values and new fields
 * are written, layer visibility is stored, annotations are included, removed or flattened,
 * bookmarks and attachments are added, and the file is converted to PDF/A or encrypted when requested.
 *
 * @param model - Document model.
 * @param sources - Bytes of the PDFs, images and attachments the model references.
 * @param options - Version, page selection, annotation handling, protection and metadata.
 * @param fonts - Font files for text the exporter draws.
 * @returns The PDF bytes and warnings.
 * @throws {ExportError} `PDFA_ENCRYPTION` when PDF/A and protection are combined,
 *   `PROTECTION_VERSION` when protection is combined with PDF 1.4, `NO_PAGES` or
 *   `INVALID_PAGE_INDEX` for a bad selection, `SOURCE_MISSING`, `SOURCE_PASSWORD`,
 *   `SOURCE_INVALID`, `SOURCE_PAGE_MISSING`, `IMAGE_UNSUPPORTED`, `FONT_LOAD`, `FONT_FORMAT`.
 * @example
 * const { bytes, warnings } = await buildPdf(model, registry, options, browserFontProvider);
 */
export async function buildPdf(
  model: DocumentModel,
  sources: SourceRegistry,
  options: PdfExportOptions,
  fonts: FontProvider,
): Promise<BuildPdfResult> {
  validateOptions(model, options);
  const warnings: ExportWarning[] = [];
  const warn = (warning: ExportWarning) => warnings.push(warning);
  const pdfaPart = pdfaPartOf(options.version);

  const loaded = await loadPdfSources(model, sources, options.pageIndices, warn);
  const primaryKey = primarySourceKey(model);
  const doc = primaryKey
    ? (loaded.get(primaryKey) as NonNullable<ReturnType<typeof loaded.get>>).doc
    : await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit);

  const kept = keptWidgetRefs(model, loaded);
  const flattened = flattenedRefs(model);
  for (const source of loaded.values()) {
    stripImported(
      source,
      new Set([...(kept.get(source.key) ?? []), ...(flattened.get(source.key) ?? [])]),
    );
  }

  const { outputPages, copiers } = await assemblePages({
    doc,
    pages: model.pages,
    pageIndices: options.pageIndices,
    loaded,
    sources,
    opaqueImages: pdfaPart === 1,
    warn,
  });
  const pageById = indexPages(outputPages);
  const ctx: ExportContext = {
    doc,
    model,
    options,
    pdfaPart,
    fonts: new FontRegistry(doc, fonts, warn),
    warn,
    outputPages,
    pageById,
  };

  const resized = placeImportedWidgets({ model, outputPages, pageById, loaded, copiers });
  for (const [key, copier] of copiers) {
    mergeDefaultResources(
      doc,
      (loaded.get(key) as NonNullable<ReturnType<typeof loaded.get>>).doc,
      copier,
    );
  }
  writeLayerState(doc, model, loaded, copiers);
  const widgets = widgetsOnPages(outputPages);
  registerWidgetFields(doc, widgets);
  pruneFields(doc, new Set(widgets));
  await updateForm(
    ctx,
    resized,
    primaryKey ? sources.get(primaryKey)?.openedFormValues : undefined,
    resized.placed,
  );

  await writeOutputAnnotations(ctx);
  flattenOutput(ctx, outputRefs(flattened, loaded, copiers));
  pruneDestinations(doc, outputPages);
  addBookmarks(doc, model.bookmarks, pageById);
  await addUserAttachments(ctx, sources);
  setPageReferences(ctx);

  writeInfo(doc, options, new Date());
  if (pdfaPart === undefined) {
    dropPdfAClaim(doc);
    writeHeader(doc, options.version);
  } else {
    applyPdfA(ctx);
  }
  if (options.protection) protectDocument(doc, options.protection, options.version);

  const bytes = await doc.save({
    useObjectStreams: usesObjectStreams(options.version),
    addDefaultPage: false,
    // pdf-lib would regenerate dirty fields with the non-embedded Helvetica.
    updateFieldAppearances: false,
  });
  return { bytes, warnings };
}

function validateOptions(model: DocumentModel, options: PdfExportOptions): void {
  if (options.protection && pdfaPartOf(options.version) !== undefined) {
    throw new ExportError("PDFA_ENCRYPTION", "PDF/A files cannot be password protected.");
  }
  // @cantoo/pdf-lib encrypts every string only when it writes object streams (PDF 1.5+); without
  // them annotation texts would stay readable without the password.
  if (options.protection && !usesObjectStreams(options.version)) {
    throw new ExportError("PROTECTION_VERSION", "Password protection needs PDF 1.5 or later.");
  }
  if (options.pageIndices.length === 0) {
    throw new ExportError("NO_PAGES", "No pages are selected for export.");
  }
  const invalid = options.pageIndices.find(
    (i) => !Number.isInteger(i) || i < 0 || i >= model.pages.length,
  );
  if (invalid !== undefined) {
    throw new ExportError("INVALID_PAGE_INDEX", `Page index ${invalid} does not exist.`);
  }
}

async function writeOutputAnnotations(ctx: ExportContext): Promise<void> {
  switch (ctx.options.annotations) {
    case "include":
    case "burnStamps":
      return writeAnnotations(ctx, true);
    case "flatten":
      return writeAnnotations(ctx, false);
    case "exclude":
      return removeAnnotations(ctx.outputPages, isMarkup);
  }
}

/** The output references of source references; secondary sources only if their copier ran. */
function outputRefs(
  bySource: ReadonlyMap<string, ReadonlySet<PDFRef>>,
  loaded: ReadonlyMap<string, { isPrimary: boolean }>,
  copiers: ReadonlyMap<string, PDFObjectCopier>,
): Set<PDFRef> {
  const result = new Set<PDFRef>();
  for (const [key, refs] of bySource) {
    const copier = copiers.get(key);
    for (const ref of refs) {
      if (loaded.get(key)?.isPrimary) result.add(ref);
      else if (copier) result.add(copier.copy(ref));
    }
  }
  return result;
}

/**
 * Flattens what the options ask for, and always the annotations the user chose to flatten
 * (`roots`, D-6d): their original appearance is drawn, their comment thread removed undrawn.
 */
function flattenOutput(ctx: ExportContext, roots: ReadonlySet<PDFRef>): void {
  const annotations = ctx.options.annotations === "flatten";
  const burn = ctx.options.annotations === "burnStamps";
  const forms = ctx.options.flattenForms;
  if (!annotations && !forms && !burn && roots.size === 0) return;
  const burned = new Set<PDFRef>();
  const burnedIds: string[] = [];
  // C3: a stamp with a comment thread (an /IRT parent) is not burned; it stays editable with its replies.
  const threaded = new Set<PDFRef>();
  for (const { page } of burn ? ctx.outputPages : []) {
    for (const ref of refsOf(asArray(ctx.doc.context, page.node.get(PDFName.of("Annots"))))) {
      const child = asDict(ctx.doc.context, ref);
      const parent = child?.get(PDFName.of("IRT"));
      // A review-status marker (/StateModel) is no reply; it goes with its burned stamp.
      if (parent instanceof PDFRef && !child?.has(PDFName.of("StateModel"))) threaded.add(parent);
    }
  }
  const filter: FlattenFilter = (subtype, annot, ref) => {
    if (roots.has(ref)) return true;
    const parent = annot.get(PDFName.of("IRT"));
    if (parent instanceof PDFRef && (roots.has(parent) || burned.has(parent))) return "remove";
    // Only model stamps carry /NdvStamp; the thread follows its stamp in /Annots.
    if (burn && subtype === "Stamp" && annot.has(PDFName.of("NdvStamp")) && !threaded.has(ref)) {
      burned.add(ref);
      const id = textOf(annot.get(PDFName.of("NM")));
      if (id) burnedIds.push(id);
      return true;
    }
    return subtype === "Widget" ? forms : annotations && isMarkup(subtype);
  };
  ctx.outputPages.forEach((page, index) => flattenPage(page, index, filter, ctx.warn));
  if (forms) ctx.doc.catalog.delete(PDFName.of("AcroForm"));
  if (burnedIds.length > 0) writeBurnedIds(ctx.doc, burnedIds);
}

const MAX_BURNED_IDS = 1000;
const MAX_BURNED_ID_LENGTH = 64;

function textOf(value: unknown): string | undefined {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

/**
 * Records the ids of burned stamps in the private catalog key `/NdvBurned`, so the importer drops
 * a stale `.xfdf` or PDF copy of them (LC9). Ids from earlier saves are kept after the new ones.
 */
function writeBurnedIds(doc: PDFDocument, ids: string[]): void {
  const previous = doc.catalog.lookupMaybe(PDFName.of("NdvBurned"), PDFArray);
  const old = (previous?.asArray() ?? []).map((item) => textOf(doc.context.lookup(item)));
  const list = [...new Set([...ids, ...old])]
    .filter((id): id is string => !!id && id.length <= MAX_BURNED_ID_LENGTH)
    .slice(0, MAX_BURNED_IDS);
  doc.catalog.set(
    PDFName.of("NdvBurned"),
    doc.context.obj(list.map((id) => PDFHexString.fromText(id))),
  );
}

/**
 * Points every annotation's `/P` at the page it ended up on. Copied, cloned and moved
 * annotations still name their old page (or none).
 */
function setPageReferences(ctx: ExportContext): void {
  const { context } = ctx.doc;
  for (const { page } of ctx.outputPages) {
    const annots = page.node.Annots();
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const annot: PDFDict | undefined = asDict(context, annots?.get(i));
      if (!annot) continue;
      annot.set(PDFName.of("P"), page.ref);
    }
  }
}
