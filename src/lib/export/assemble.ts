import {
  degrees,
  PDFArray,
  PDFName,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
  PDFRef,
  type PDFDocument,
} from "@cantoo/pdf-lib";
import type { PageRef, SourceRegistry } from "../model/types";
import { prepareForeignSource, relinkCopiedPage } from "./foreign";
import { embedImage } from "./images";
import { asArray, asDict, nameOf, refsOf } from "./pdfObjects";
import { requireSource, type LoadedSource } from "./sources";
import { ExportError, type WarningSink } from "./types";

/** A page of the output document and the model page it was built from. */
export interface OutputPage {
  model: PageRef;
  page: PDFPage;
}

/** Inputs for {@link assemblePages}. */
export interface AssembleInput {
  doc: PDFDocument;
  pages: readonly PageRef[];
  pageIndices: readonly number[];
  loaded: ReadonlyMap<string, LoadedSource>;
  sources: SourceRegistry;
  /** PDF/A-1: images must not carry transparency. */
  opaqueImages: boolean;
  warn: WarningSink;
}

/** Result of {@link assemblePages}. */
export interface AssembleResult {
  outputPages: OutputPage[];
  /** One copier per secondary source; reuse it to copy further objects from that source. */
  copiers: Map<string, PDFObjectCopier>;
}

/**
 * Rebuilds the page tree of the output document in the selected order.
 *
 * Primary pages are reused in place so their annotations, fields and outline targets keep their
 * object identity. Pages of other PDFs are copied, image and blank pages are created. A source
 * page used a second time is cloned so both output pages can carry different annotations.
 * Unselected primary pages are deleted.
 *
 * @param input - Document, model pages, selection and sources.
 * @returns The output pages in order, and the copiers used for secondary sources.
 * @throws {ExportError} `SOURCE_PAGE_MISSING` when a model page points past the end of its PDF,
 *   `IMAGE_UNSUPPORTED` when an image page is neither PNG nor JPEG.
 */
export async function assemblePages(input: AssembleInput): Promise<AssembleResult> {
  const { doc, loaded } = input;
  const primaryPages = detachAllPages(doc);
  const copiers = new Map<string, PDFObjectCopier>();
  const firstUse = new Map<string, PDFPage>();
  const outputPages: OutputPage[] = [];

  for (const source of loaded.values()) {
    if (!source.isPrimary) prepareForeignSource(source);
  }

  for (const index of input.pageIndices) {
    const model = input.pages[index];
    const page = await buildPage(input, model, primaryPages, copiers, firstUse);
    page.setRotation(degrees((model.baseRotation + model.rotation) % 360));
    outputPages.push({ model, page });
  }

  relinkForeignPages(outputPages, firstUse);
  return { outputPages, copiers };
}

async function buildPage(
  input: AssembleInput,
  model: PageRef,
  primaryPages: PDFPage[],
  copiers: Map<string, PDFObjectCopier>,
  firstUse: Map<string, PDFPage>,
): Promise<PDFPage> {
  const { doc } = input;
  const { source } = model;
  if (source.kind === "blank") return doc.addPage(pageBox(model));
  if (source.kind === "image") return imagePage(input, model, source.sourceKey);

  const useKey = `${source.sourceKey}#${source.index}`;
  const earlier = firstUse.get(useKey);
  if (earlier) return doc.addPage(clonePage(doc, earlier));

  const loadedSource = input.loaded.get(source.sourceKey) as LoadedSource;
  let page: PDFPage;
  if (loadedSource.isPrimary) {
    page = pageAt(primaryPages, source.index, loadedSource);
    doc.context.assign(page.ref, page.node);
  } else {
    const sourcePage = pageAt(loadedSource.doc.getPages(), source.index, loadedSource);
    let copier = copiers.get(source.sourceKey);
    if (!copier) {
      copier = PDFObjectCopier.for(loadedSource.doc.context, doc.context);
      copiers.set(source.sourceKey, copier);
    }
    const leaf = copier.copy(sourcePage.node);
    page = PDFPage.of(leaf, doc.context.register(leaf), doc);
  }
  firstUse.set(useKey, page);
  return doc.addPage(page);
}

function pageAt(pages: PDFPage[], index: number, source: LoadedSource): PDFPage {
  const page = pages[index];
  if (!page) {
    throw new ExportError("SOURCE_PAGE_MISSING", `"${source.file.name}" has no page ${index + 1}.`);
  }
  return page;
}

/**
 * Removes every page from the document's page tree but keeps the page objects, so they can be
 * re-inserted in any order. pdf-lib deletes removed pages from the context; callers re-register
 * the ones they keep.
 */
function detachAllPages(doc: PDFDocument): PDFPage[] {
  const pages = doc.getPages();
  for (let i = pages.length - 1; i >= 0; i--) {
    // Inherited attributes live on page tree nodes that disappear with the old tree.
    for (const key of PDFPageLeaf.InheritableEntries) {
      const name = PDFName.of(key);
      const value = pages[i].node.getInheritableAttribute(name);
      if (value && !pages[i].node.get(name)) pages[i].node.set(name, value);
    }
    doc.removePage(i);
  }
  return pages;
}

/**
 * Creates a second page object sharing the content of `original`. Content streams and resources
 * are shared; the contents array and annotations are copied so both pages can be changed
 * independently. Form widgets are left out because a widget belongs to exactly one page.
 */
function clonePage(doc: PDFDocument, original: PDFPage): PDFPage {
  const { context } = doc;
  const leaf = original.node.clone();
  const contents = original.node.Contents();
  if (contents instanceof PDFArray) leaf.set(PDFName.of("Contents"), contents.clone());

  const annots: PDFRef[] = [];
  for (const ref of refsOf(asArray(context, original.node.get(PDFName.of("Annots"))))) {
    const annot = asDict(context, ref);
    const subtype = annot && nameOf(context, annot, "Subtype");
    if (!annot || subtype === "Widget" || subtype === "Popup") continue;
    const copy = annot.clone();
    copy.delete(PDFName.of("Popup"));
    annots.push(context.register(copy));
  }
  leaf.set(PDFName.of("Annots"), context.obj(annots));
  return PDFPage.of(leaf, context.register(leaf), doc);
}

async function imagePage(input: AssembleInput, model: PageRef, key: string): Promise<PDFPage> {
  const file = requireSource(input.sources, key);
  const image = await embedImage(input.doc, file.bytes, input.opaqueImages);
  if (!image) {
    throw new ExportError("IMAGE_UNSUPPORTED", `"${file.name}" is neither PNG nor JPEG.`);
  }
  const page = input.doc.addPage(pageBox(model));
  const [x, y] = origin(model);
  page.setMediaBox(x, y, model.width, model.height);
  page.drawImage(image, { x, y, width: model.width, height: model.height });
  return page;
}

function pageBox(model: PageRef): [number, number] {
  return [model.width, model.height];
}

function origin(model: PageRef): [number, number] {
  return [model.originX ?? 0, model.originY ?? 0];
}

function relinkForeignPages(outputPages: OutputPage[], firstUse: Map<string, PDFPage>): void {
  for (const { model, page } of outputPages) {
    const { source } = model;
    if (source.kind !== "pdf") continue;
    relinkCopiedPage(
      page,
      (sourceIndex) => firstUse.get(`${source.sourceKey}#${sourceIndex}`)?.ref,
    );
  }
}
