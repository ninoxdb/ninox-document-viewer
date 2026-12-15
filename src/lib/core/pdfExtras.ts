import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describeLayers, type PdfJsGroupEntry, type SourceLayers } from "../pdf/layers";
import type { PageFile } from "./loadPdf";

/** An entry of the document outline (table of contents). */
export interface OutlineNode {
  title: string;
  /** Zero-based page index in the original source, or null for external links. */
  pageIndex: number | null;
  url: string | null;
  bold: boolean;
  italic: boolean;
  children: OutlineNode[];
}

/** A file embedded in a source PDF: in its attachment list or attached to a page. */
export interface PdfEmbeddedFile {
  /** Unique key: `<sourceKey>:<pdf.js id>` or `<sourceKey>:page-file:<n>`. */
  key: string;
  name: string;
  description: string;
  bytes: Uint8Array;
  /** Zero-based source page of a file attached to a page; absent for the attachment list. */
  pageIndex?: number;
}

/** Plain text of a page plus where each pdf.js text item starts in it. */
export interface PageText {
  text: string;
  /** Start offset of each text item (same order as the text layer's spans). */
  itemStarts: number[];
  /** Geometry of each text item in PDF user space, same order as `itemStarts`. */
  items: TextItemBox[];
}

/** Where a pdf.js text item sits: its transform and its advance width, in PDF user space. */
export interface TextItemBox {
  /** Text matrix `[a, b, c, d, e, f]` of the item's start. */
  transform: number[];
  /** Advance width along the baseline. */
  width: number;
  /** Font height. */
  height: number;
  /** Length of the item's text in UTF-16 units (without the line break the text adds). */
  length: number;
}

/**
 * Reads the outline of a PDF with the page index of each entry.
 *
 * @param display - pdf.js document.
 * @returns The outline tree; empty when the PDF has none.
 */
export async function readOutline(display: PDFDocumentProxy): Promise<OutlineNode[]> {
  const outline = await display.getOutline();
  const toNodes = async (items: NonNullable<typeof outline>): Promise<OutlineNode[]> =>
    Promise.all(
      items.map(async (item) => {
        let pageIndex: number | null = null;
        try {
          const dest =
            typeof item.dest === "string" ? await display.getDestination(item.dest) : item.dest;
          const target = Array.isArray(dest) ? dest[0] : null;
          if (typeof target === "number") pageIndex = target;
          else if (target && typeof target === "object")
            pageIndex = await display.getPageIndex(target as never);
        } catch {
          pageIndex = null;
        }
        return {
          title: item.title,
          pageIndex,
          url: item.url ?? null,
          bold: item.bold,
          italic: item.italic,
          children: item.items?.length ? await toNodes(item.items) : [],
        };
      }),
    );
  return outline ? toNodes(outline) : [];
}

/**
 * Reads the files embedded in a PDF: its attachment list first, then files attached to pages.
 *
 * @param display - pdf.js document.
 * @param sourceKey - Key of the source, used in the files' keys.
 * @param pageFiles - Files attached to pages, as {@link loadPdf} found them.
 * @returns The files with their bytes.
 */
export async function readEmbeddedFiles(
  display: PDFDocumentProxy,
  sourceKey: string,
  pageFiles: readonly PageFile[],
): Promise<PdfEmbeddedFile[]> {
  // pdf.js 6 returns a Map and may leave `content` out; it is then fetched by id.
  const attachments = await display.getAttachments();
  const files: PdfEmbeddedFile[] = [];
  for (const [id, a] of attachments ?? []) {
    const content = a.content ?? (await display.getAttachmentContent(id));
    if (!content) continue;
    files.push({
      key: `${sourceKey}:${id}`,
      name: a.filename,
      description: a.description ?? "",
      bytes: content,
    });
  }
  pageFiles.forEach((f, i) => {
    files.push({
      key: `${sourceKey}:page-file:${i}`,
      name: f.name,
      description: f.description,
      bytes: f.bytes,
      pageIndex: f.pageIndex,
    });
  });
  return files;
}

/**
 * Extracts the plain text of a pdf.js page, one line break after each item that ends a line.
 *
 * @param page - pdf.js page.
 * @returns Text, item offsets and item geometry.
 */
export async function readPageText(page: PDFPageProxy): Promise<PageText> {
  const content = await page.getTextContent();
  let text = "";
  const itemStarts: number[] = [];
  const items: TextItemBox[] = [];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    itemStarts.push(text.length);
    items.push({
      transform: item.transform as number[],
      width: item.width,
      height: item.height,
      length: item.str.length,
    });
    text += item.str;
    if (item.hasEOL) text += "\n";
  }
  return { text, itemStarts, items };
}

/** pdf.js layer config of a source. */
export type OptionalContentConfig = Awaited<
  ReturnType<PDFDocumentProxy["getOptionalContentConfig"]>
>;

/**
 * Describes the layers of a PDF source from its pdf.js layer config.
 *
 * @param sourceKey - Key of the source.
 * @param fileName - Name of the source file.
 * @param config - pdf.js layer config.
 * @param defaults - Visibility of each layer when the file opened.
 * @returns The layers, or null when the PDF has none.
 */
export function layersOf(
  sourceKey: string,
  fileName: string,
  config: OptionalContentConfig,
  defaults: ReadonlyMap<string, boolean>,
): SourceLayers | null {
  const entries = [...config].map(([id, group]): [string, PdfJsGroupEntry] => [
    id,
    { name: group.name, visible: defaults.get(id) ?? true, rbGroups: group.rbGroups },
  ]);
  return describeLayers(sourceKey, fileName, config.getOrder(), entries);
}

/**
 * Each layer's visibility as the file opens.
 *
 * @param config - pdf.js layer config, before anything changed it.
 * @returns Visibility by pdf.js group id.
 */
export function layerDefaults(config: OptionalContentConfig): Map<string, boolean> {
  return new Map([...config].map(([id, group]) => [id, group.visible as boolean]));
}
