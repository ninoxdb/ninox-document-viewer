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
  /**
   * Where each character boundary lies, as a share of `width` (`length + 1` values from 0 to 1),
   * from the font's glyph widths. Absent when they are unknown; positions are then interpolated.
   */
  offsets?: number[];
}

/** The part of a pdf.js font object (`fontExtraProperties`) that holds glyph widths. */
export interface FontWidths {
  /** Glyph widths by character code, for simple fonts. */
  widths?: Record<number, number>;
  defaultWidth?: number;
  /** Glyph names by code that replace the encoding; codes then differ from Unicode. */
  differences?: Record<number, string> | readonly unknown[];
  isType3Font?: boolean;
  /** pdf.js font type, e.g. `Type1`, `TrueType`, `Type0` (composite). */
  type?: string;
}

/**
 * Character boundaries of an item's text from the glyph widths of a simple font, as shares of the
 * item's width (the text layer of the viewer places characters the same way, from the font's
 * advances scaled to the item's width).
 *
 * Only for text whose characters are their own codes: Latin-1 outside 0x80-0x9F, in a simple
 * (non-composite, non-Type 3) font without a `/Differences` remapping.
 *
 * @param str - The item's text.
 * @param font - The item's font as pdf.js reports it.
 * @returns `str.length + 1` boundaries from 0 to 1, or undefined when the widths are unknown.
 */
export function glyphOffsets(str: string, font: FontWidths | undefined): number[] | undefined {
  if (!font?.widths || font.isType3Font || font.type === "Type0") return undefined;
  if (Object.values(font.differences ?? {}).some(Boolean)) return undefined;
  const advances: number[] = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code > 0xff || (code >= 0x80 && code <= 0x9f)) return undefined;
    const width = font.widths[code] ?? (font.defaultWidth || undefined);
    if (width === undefined || width < 0) return undefined;
    advances.push(width);
  }
  const total = advances.reduce((sum, w) => sum + w, 0);
  if (!(total > 0)) return undefined;
  const offsets = [0];
  for (const width of advances) offsets.push(offsets[offsets.length - 1] + width / total);
  offsets[offsets.length - 1] = 1;
  return offsets;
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
 * @param options - `glyphOffsets` adds each item's character boundaries from its font's glyph
 *   widths (needs a document opened with `fontExtraProperties`; loads the page's operator list).
 * @returns Text, item offsets and item geometry.
 */
export async function readPageText(
  page: PDFPageProxy,
  options: { glyphOffsets?: boolean } = {},
): Promise<PageText> {
  const content = await page.getTextContent();
  let text = "";
  const itemStarts: number[] = [];
  const items: TextItemBox[] = [];
  const fonts: { str: string; fontName: string }[] = [];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    itemStarts.push(text.length);
    items.push({
      transform: item.transform as number[],
      width: item.width,
      height: item.height,
      length: item.str.length,
    });
    fonts.push({ str: item.str, fontName: item.fontName });
    text += item.str;
    if (item.hasEOL) text += "\n";
  }
  if (options.glyphOffsets && items.length > 0) {
    // The operator list loads the page's fonts into `commonObjs`; with `fontExtraProperties`
    // they keep their glyph widths.
    await page.getOperatorList();
    items.forEach((item, i) => {
      const { str, fontName } = fonts[i];
      const font = page.commonObjs.has(fontName)
        ? (page.commonObjs.get(fontName) as FontWidths)
        : undefined;
      const offsets = glyphOffsets(str, font);
      if (offsets) item.offsets = offsets;
    });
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
