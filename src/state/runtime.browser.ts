import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { closePdf } from "../lib/pdf/pdfjs.browser";
import type { PageRef, SourceFile } from "../lib/model/types";
import { describeLayers, type PdfJsGroupEntry, type SourceLayers } from "../lib/pdf/layers";
import type { DecodedText } from "../lib/text/decode";
import type { TextLanguage } from "../lib/text/languages";

/** Plain text of a page plus where each pdf.js text item starts in it. */
export interface PageText {
  text: string;
  /** Start offset of each text item (same order as the text layer's spans). */
  itemStarts: number[];
}

/** A text file as opened, with the language it is highlighted in. */
export interface OpenTextFile extends DecodedText {
  language: TextLanguage;
}

type OptionalContentConfig = Awaited<ReturnType<PDFDocumentProxy["getOptionalContentConfig"]>>;

/** pdf.js layer config of a source and each layer's visibility when the file opened. */
interface LayerState {
  config: OptionalContentConfig;
  defaults: Map<string, boolean>;
}

/**
 * Non-serializable resources of one viewer instance: file bytes, pdf.js
 * documents, object URLs and caches. Kept out of the state store so undo
 * snapshots stay small.
 */
export class ViewerRuntime {
  readonly sources = new Map<string, SourceFile>();
  readonly pdfDocs = new Map<string, PDFDocumentProxy>();
  readonly imageUrls = new Map<string, string>();
  readonly embeddedFiles = new Map<string, { name: string; bytes: Uint8Array }>();
  private readonly textCache = new Map<string, Promise<PageText>>();
  private readonly thumbnailCache = new Map<string, Promise<string>>();
  private readonly layerStates = new Map<string, Promise<LayerState>>();
  /** Model ids of the annotations loaded from the opened PDF, by source key (XFDF `<delete>`). */
  readonly sourcedIds = new Map<string, Set<string>>();
  /** A polygon or polyline is being drawn; Escape then cancels only that draft. */
  polyDraft = false;
  /** Comments with replies whose owner confirmed editing them; asked once per viewer session. */
  readonly confirmedEdits = new Set<string>();
  /** Annotations and replies the user created in this viewer; they get the name given later (#120). */
  readonly ownItemIds = new Set<string>();

  /**
   * Marks whether a page has an unfinished polygon or polyline (see {@link polyDraft}).
   *
   * @param active - True while the draft exists.
   */
  setPolyDraft(active: boolean): void {
    this.polyDraft = active;
  }
  /** Bytes of the open DOCX, PPTX, XLSX or DXF file. */
  officeBytes: Uint8Array | null = null;
  /** Page 1 of the rendered Office document as a PDF (LC8 thumbnail); set by the Office view. */
  officeFirstPagePdf: (() => Promise<Uint8Array | null>) | null = null;

  /** Registers the Office view's page-1 PDF for the version thumbnail (LC8), or null on unmount. */
  setOfficeFirstPagePdf(make: (() => Promise<Uint8Array | null>) | null): void {
    this.officeFirstPagePdf = make;
  }
  /** Save and print actions of the DOCX, PPTX, XLSX or DXF view while one is shown. */
  officeActions: { exportPdf(): void; print(): void } | null = null;

  /**
   * Registers the actions of the visible DOCX, PPTX, XLSX or DXF view.
   *
   * @param actions - Actions, or null when the view unmounts.
   */
  setOfficeActions(actions: { exportPdf(): void; print(): void } | null): void {
    this.officeActions = actions;
  }

  textFile: OpenTextFile | null = null;
  /** Save and print actions of the text view while one is shown. */
  /**
   * `saveToHost` is set when the host stores text (`onSaveText`) and the text is editable (LT13).
   * Both saves resolve to whether they succeeded.
   */
  textActions: {
    save(): Promise<boolean>;
    print(): void;
    saveToHost?: () => Promise<boolean>;
  } | null = null;

  /**
   * Registers the actions of the visible text view.
   *
   * @param actions - Actions, or null when the view unmounts.
   */
  setTextActions(actions: ViewerRuntime["textActions"]): void {
    this.textActions = actions;
  }

  /**
   * Returns the pdf.js page behind a page reference.
   *
   * @param page - A page with a `pdf` source.
   * @returns The pdf.js page, or null for image and blank pages.
   */
  async getPdfPage(page: PageRef): Promise<PDFPageProxy | null> {
    if (page.source.kind !== "pdf") return null;
    const doc = this.pdfDocs.get(page.source.sourceKey);
    return doc ? doc.getPage(page.source.index + 1) : null;
  }

  /**
   * Extracts and caches the plain text of a page.
   *
   * @param page - The page.
   * @returns Text and item offsets; empty for image and blank pages.
   */
  getPageText(page: PageRef): Promise<PageText> {
    const key = sourceId(page);
    let cached = this.textCache.get(key);
    if (!cached) {
      cached = this.loadText(page);
      this.textCache.set(key, cached);
    }
    return cached;
  }

  private async loadText(page: PageRef): Promise<PageText> {
    const pdfPage = await this.getPdfPage(page);
    if (!pdfPage) return { text: "", itemStarts: [] };
    const content = await pdfPage.getTextContent();
    let text = "";
    const itemStarts: number[] = [];
    for (const item of content.items) {
      if (!("str" in item)) continue;
      itemStarts.push(text.length);
      text += item.str;
      if (item.hasEOL) text += "\n";
    }
    return { text, itemStarts };
  }

  /**
   * Renders and caches a small preview image of a page.
   *
   * @param page - The page.
   * @param width - Target width in CSS pixels.
   * @param layers - Layer visibility the user changed for the page's source.
   * @returns An object URL of a PNG.
   */
  getThumbnail(
    page: PageRef,
    width: number,
    layers?: Readonly<Record<string, boolean>>,
  ): Promise<string> {
    const key = `${sourceId(page)}:${width}:${layers ? JSON.stringify(layers) : ""}`;
    let cached = this.thumbnailCache.get(key);
    if (!cached) {
      cached = this.renderThumbnail(page, width, layers);
      this.thumbnailCache.set(key, cached);
      cached.catch(() => this.thumbnailCache.delete(key));
    }
    return cached;
  }

  private async renderThumbnail(
    page: PageRef,
    width: number,
    layers: Readonly<Record<string, boolean>> | undefined,
  ): Promise<string> {
    if (page.source.kind === "image") return this.imageUrls.get(page.source.sourceKey) ?? "";
    const canvas = document.createElement("canvas");
    const scale = (width * Math.min(2, window.devicePixelRatio || 1)) / page.width;
    canvas.width = Math.max(1, Math.round(page.width * scale));
    canvas.height = Math.max(1, Math.round(page.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const pdfPage = await this.getPdfPage(page);
    if (pdfPage) {
      const viewport = pdfPage.getViewport({ scale, rotation: 0 });
      await pdfPage.render({
        canvas,
        canvasContext: ctx,
        viewport,
        optionalContentConfigPromise: this.optionalContent(page, layers),
      }).promise;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return blob ? URL.createObjectURL(blob) : "";
  }

  /**
   * Returns the layer config to render a page with, with the user's choices applied.
   *
   * @param page - The page.
   * @param layers - Layer visibility the user changed for the page's source.
   * @returns The config for pdf.js' `render`, or undefined for pages that are not PDF pages.
   */
  optionalContent(
    page: PageRef,
    layers: Readonly<Record<string, boolean>> | undefined,
  ): Promise<OptionalContentConfig> | undefined {
    if (page.source.kind !== "pdf") return undefined;
    return this.layerState(page.source.sourceKey)?.then(({ config, defaults }) => {
      for (const [id, visible] of defaults)
        config.setVisibility(id, layers?.[id] ?? visible, false);
      return config;
    });
  }

  /**
   * Reads the layers of a PDF source.
   *
   * @param sourceKey - Key of a source registered with a pdf.js document.
   * @returns The layers, or null when the PDF has none or the source is unknown.
   */
  async readLayers(sourceKey: string): Promise<SourceLayers | null> {
    const state = await this.layerState(sourceKey);
    if (!state) return null;
    const entries = [...state.config].map(([id, group]): [string, PdfJsGroupEntry] => [
      id,
      { name: group.name, visible: state.defaults.get(id) ?? true, rbGroups: group.rbGroups },
    ]);
    return describeLayers(
      sourceKey,
      this.sources.get(sourceKey)?.name ?? "",
      state.config.getOrder(),
      entries,
    );
  }

  private layerState(sourceKey: string): Promise<LayerState> | undefined {
    let cached = this.layerStates.get(sourceKey);
    if (!cached) {
      const doc = this.pdfDocs.get(sourceKey);
      if (!doc) return undefined;
      // One config per source, read once: later renders change it in place.
      cached = doc.getOptionalContentConfig().then((config) => ({
        config,
        defaults: new Map([...config].map(([id, group]) => [id, group.visible as boolean])),
      }));
      this.layerStates.set(sourceKey, cached);
    }
    return cached;
  }

  /**
   * Registers a source file and, for PDFs, its pdf.js document used for display.
   *
   * @param source - The source.
   * @param displayDoc - pdf.js document to render; may differ from the source bytes.
   */
  addSource(source: SourceFile, displayDoc?: PDFDocumentProxy): void {
    this.sources.set(source.key, source);
    if (displayDoc) this.pdfDocs.set(source.key, displayDoc);
    if (source.kind === "image") {
      const blob = new Blob([source.bytes as BlobPart], { type: source.mimeType });
      this.imageUrls.set(source.key, URL.createObjectURL(blob));
    }
  }

  /**
   * Releases a source no page uses (an insert that was cancelled).
   *
   * @param key - Source key.
   */
  removeSource(key: string): void {
    const doc = this.pdfDocs.get(key);
    if (doc) void closePdf(doc);
    const url = this.imageUrls.get(key);
    if (url) URL.revokeObjectURL(url);
    this.sources.delete(key);
    this.sourcedIds.delete(key);
    this.pdfDocs.delete(key);
    this.imageUrls.delete(key);
    this.layerStates.delete(key);
  }

  /** Releases every document, cache and object URL. */
  reset(): void {
    for (const doc of this.pdfDocs.values()) void closePdf(doc);
    for (const url of this.imageUrls.values()) URL.revokeObjectURL(url);
    for (const promise of this.thumbnailCache.values()) {
      // A render cancelled by closing its document rejects; nothing to revoke then.
      void promise.then(
        (url) => url.startsWith("blob:") && URL.revokeObjectURL(url),
        () => undefined,
      );
    }
    this.sources.clear();
    this.sourcedIds.clear();
    this.pdfDocs.clear();
    this.imageUrls.clear();
    this.embeddedFiles.clear();
    this.textCache.clear();
    this.thumbnailCache.clear();
    this.layerStates.clear();
    this.officeBytes = null;
    this.textFile = null;
  }
}

/** Identifies the rendered content of a page independent of its position. */
function sourceId(page: PageRef): string {
  const s = page.source;
  return s.kind === "pdf"
    ? `${s.sourceKey}#${s.index}`
    : s.kind === "image"
      ? s.sourceKey
      : "blank";
}
