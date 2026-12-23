import { zipSync } from "fflate";
import { AnnotationType, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildPdf, ExportError } from "../lib/export";
import { browserFontProvider } from "../lib/export/fonts.browser";
import { sourceProtection } from "../lib/export/protect";
import type { NinoxDocumentViewerProps } from "../components/NinoxDocumentViewer/NinoxDocumentViewer";
import { detectFileKind, detectImageFormat, withExtension, type FileKind } from "../lib/fileType";
import { viewSize } from "../lib/geometry";
import type { Translate } from "../lib/i18n";
import { decodeImage, ImageDecodeError } from "../lib/image/decodeImage.browser";
import { createId } from "../lib/model/id";
import {
  addAnnotations,
  addAttachment,
  insertPages,
  setFormValue,
  type InsertedContent,
} from "../lib/model/mutations";
import type {
  Annotation,
  DocumentModel,
  FieldValue,
  FormWidget,
  PageRef,
  PdfExportOptions,
  PdfProtection,
  Rotation,
  SourceFile,
} from "../lib/model/types";
import {
  importPageAnnotations,
  readAnnotationExtras,
  type PdfAnnotationExtras,
} from "../lib/pdf/importAnnotations";
import { closePdf, openPdf, PdfPasswordError } from "../lib/pdf/pdfjs.browser";
import { rasterizePdf } from "../lib/pdf/rasterize.browser";
import { isSignedPdf, readSignatureInfo } from "../lib/pdf/signatureInfo";
import { createDisplayPdf, parsePdfJsRef } from "../lib/pdf/stripAnnotations";
import type { PlatformAdapter } from "../lib/platform/types";
import { findMatches, type SearchOptions } from "../lib/search";
import type { KeyValueStore } from "../lib/storage/kvStore";
import {
  mergeLibrary,
  sanitizeLibrary,
  type LibraryItem,
  type LibraryList,
} from "../lib/storage/library";
import { SETTINGS_KEY, type ViewerSettings } from "../lib/storage/settings";
import { decodeText, encodeText } from "../lib/text/decode";
import { TEXT_FILE_ACCEPT, textLanguageFor } from "../lib/text/languages";
import { isFieldTool, restoredTool } from "../lib/tools";
import { parseXfdf, type XfdfImport } from "../lib/xfdf/parseXfdf";
import { serializeXfdf } from "../lib/xfdf/serializeXfdf";
import type { ViewerRuntime } from "./runtime.browser";
import {
  isOfficeMode,
  isReadOnlyMode,
  MAX_ZOOM,
  MIN_ZOOM,
  NO_LIST_FILTERS,
  selectDirty,
  selectDoc,
  type OutlineNode,
  type ViewerState,
  type ViewerStore,
} from "./store";
import { STRUCTURAL_MAX_BYTES, type StructuralInputs } from "./structural";

/** A file handed to the viewer. */
export interface InputFile {
  bytes: Uint8Array;
  name: string;
}

/** What the export dialog asks for. */
export type ExportRequest =
  | { format: "pdf"; fileName: string; options: PdfExportOptions }
  | {
      format: "png" | "jpeg";
      fileName: string;
      options: PdfExportOptions;
      dpi: number;
      quality: number;
    };

/** What the print dialog asks for. */
export interface PrintRequest {
  pageIndices: number[];
  annotations: "include" | "exclude";
  orientation: "auto" | "portrait" | "landscape";
  scaling: "fit" | "actual";
}

/** Size of a page as laid out at zoom 1, in CSS pixels. */
export interface PageSize {
  width: number;
  height: number;
}

interface LoadedPdf {
  source: SourceFile;
  display: PDFDocumentProxy;
  content: InsertedContent;
  /** Files attached to pages through FileAttachment annotations. */
  pageFiles: Array<{ pageIndex: number; name: string; description: string; bytes: Uint8Array }>;
  /** Model ids of imported annotations with foreign detail (D-5). */
  foreignIds: string[];
}

/** File kinds `onPickFile` may receive: those the viewer can display. */
const HOST_PICKABLE = new Set<FileKind>(["pdf", "image", "docx", "pptx", "xlsx", "dxf", "text"]);

/** LC9/C3: stamps and signatures burned into an image; one with a comment thread stays an annotation. */
const isBurnableStamp = (a: Annotation) => a.type === "stamp" && a.replies.length === 0;

/** Space goToPage leaves above a page top, in CSS pixels. */
const TOP_INSET = 8;

const ZOOM_STEPS = [
  0.1, 0.25, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8,
];

/** The page annotations the PDF importer left to pdf.js, as kept on the source (NinoxDocumentViewerMergeXfdf MX6). */
function skippedAnnotations(
  extras: ReadonlyMap<string, PdfAnnotationExtras> | undefined,
  importedIds: readonly string[],
): Pick<SourceFile, "skippedNames" | "unnamedSkipped"> {
  const imported = new Set(importedIds);
  const skipped = [...(extras ?? [])].filter(
    ([key, entry]) => !imported.has(key) && entry.subtype !== "Widget",
  );
  return {
    skippedNames: skipped.flatMap(([, entry]) => (entry.name ? [entry.name] : [])),
    unnamedSkipped: skipped.some(
      ([, entry]) => !entry.name && entry.subtype !== "Popup" && entry.subtype !== "Link",
    ),
  };
}

/**
 * Whether writing `xfdf` into the source PDF could duplicate an annotation: it names (or deletes) one
 * the importer skipped, so both would end up with the same `/NM`, or the PDF has annotations without
 * `/NM` the XFDF may hold an unrecognisable copy of.
 */
function mayDuplicate(xfdf: XfdfImport, source: SourceFile | undefined): boolean {
  if (!source) return false;
  const named = new Set([
    ...xfdf.annotations.flatMap((a) => [a.id, ...a.replies.map((r) => r.id)]),
    ...xfdf.deletedIds,
  ]);
  return (
    !!source.unnamedSkipped ||
    !!source.skippedNames?.some((name) => named.has(name)) ||
    !!source.unnamedIds?.some((id) => !named.has(id))
  );
}

/**
 * Orchestrates everything that needs more than a state change: opening files,
 * import/export, printing, search, scrolling and persistence. One per viewer instance.
 */
export class ViewerController {
  private scroller: HTMLElement | null = null;
  private pageTops: number[] = [];
  private registeredSizes: PageSize[] = [];
  private zoomAnchor: {
    page: number;
    x: number;
    y: number;
    clientX: number;
    clientY: number;
  } | null = null;
  private pendingOpen: {
    file: InputFile;
    mode: "open" | "insert";
    index: number;
    keepCurrent?: () => boolean;
  } | null = null;
  private searchToken = 0;
  /** Counts document resets, so async work can tell that its document was replaced. */
  documentGeneration = 0;
  /** The viewer is unmounted: a file from a picker still open then is ignored. */
  private closed = false;
  /** Counts the files chosen, see {@link chooseFile}. */
  private choices = 0;
  /** The newest choice that got to replacing the document, see {@link claimOpen}. */
  private newestOpen = 0;
  private settingsTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingSettings: ViewerSettings | null = null;
  /** The host's `onPickFile` (upload mode); locally chosen files go to it instead of `open`. */
  private pickHandler: NinoxDocumentViewerProps["onPickFile"];
  /** A file handed to `pickHandler` is still being handled; local opens are ignored meanwhile. */
  private picking = false;

  constructor(
    private readonly store: ViewerStore,
    private readonly runtime: ViewerRuntime,
    readonly platform: PlatformAdapter,
    private storage: KeyValueStore | null,
    private t: Translate,
  ) {}

  /** Connects persistent storage once it is open. */
  attachStorage(storage: KeyValueStore): void {
    this.storage = storage;
  }

  /** Updates the translation function after a language change. */
  setTranslator(t: Translate): void {
    this.t = t;
  }

  /** Sets the host's `onPickFile`; `undefined` opens local files in the viewer again. */
  setPickHandler(handler: NinoxDocumentViewerProps["onPickFile"]): void {
    this.pickHandler = handler;
  }

  /**
   * Marks the viewer as mounted.
   *
   * @returns The cleanup for the unmount.
   */
  mount(): () => void {
    this.closed = false;
    return () => {
      this.closed = true;
      // The document is gone: a save still waiting would write an empty file.
      this.documentGeneration++;
      // Drops the files chosen before.
      this.claimOpen();
      this.runtime.reset();
    };
  }

  // ---------------------------------------------------------------- scrolling & zoom

  /**
   * Connects the element that scrolls the pages. Views without a PDF model (DOCX, PPTX, XLSX)
   * pass their page sizes at zoom 1, which the fit zoom modes need.
   */
  registerScroller(el: HTMLElement | null, pageTops: number[], pageSizes: PageSize[] = []): void {
    this.scroller = el;
    this.pageTops = pageTops;
    this.registeredSizes = pageSizes;
  }

  /** Page sizes at zoom 1: from the PDF model, else what the view registered. */
  private pageSizes(): PageSize[] {
    const doc = selectDoc(this.store.getState());
    return doc ? doc.pages.map((page) => viewSize(page, 1)) : this.registeredSizes;
  }

  /** Scrolls so a page's top is visible; with Sync scrolling the other pane goes there too (SS2a). */
  goToPage(index: number, behavior: ScrollBehavior = "auto"): void {
    const count = this.pageSizes().length;
    if (count === 0 || !this.scroller) return;
    const clamped = Math.max(0, Math.min(count - 1, index));
    // Page 1 starts at the very top, so every pane (also a compare pane opened later) shows it alike (LC4).
    const top = clamped === 0 ? 0 : (this.pageTops[clamped] ?? 0) - TOP_INSET;
    this.scroller.scrollTo({ top, behavior });
    this.store.setState({ currentPage: clamped });
    this.syncPeer?.follow(clamped, 0);
  }

  // ---------------------------------------------------------------- sync scrolling (compare)

  /** The other compare pane while "Sync scrolling" is on (spec-sync-scroll SS2). */
  private syncPeer: ViewerController | null = null;
  /** Set before a follower scroll; its scroll events then do not move the leader. */
  private following = false;

  /** Pairs this pane with the other compare pane, or ends the pairing (null). */
  syncWith(peer: ViewerController | null): void {
    if (this.syncPeer) this.syncPeer.syncPeer = null;
    this.syncPeer = peer;
    if (peer) peer.syncPeer = this;
  }

  /**
   * Current page and the relative position of the view top in it (SS2b). Measured from where
   * goToPage puts a page top, so a page jump is fraction 0.
   */
  scrollPosition(): { page: number; fraction: number } | null {
    const sizes = this.pageSizes();
    const page = Math.min(this.store.getState().currentPage, sizes.length - 1);
    if (!this.scroller || page < 0) return null;
    const top = this.scroller.scrollTop + TOP_INSET - (this.pageTops[page] ?? 0);
    return { page, fraction: top / (sizes[page].height * this.store.getState().zoom) };
  }

  /** Follower side: goes to `page` (its last page at most) and `fraction`, without moving the leader. */
  follow(page: number, fraction: number): void {
    const sizes = this.pageSizes();
    if (sizes.length === 0 || !this.scroller) return;
    const target = Math.max(0, Math.min(sizes.length - 1, page));
    const offset = fraction * sizes[target].height * this.store.getState().zoom;
    this.following = true;
    // Two frames: a follow from a scroll handler gets its scroll event in the next frame, after
    // a single rAF of this frame has already run.
    requestAnimationFrame(() => requestAnimationFrame(() => (this.following = false)));
    this.scroller.scrollTo({ top: (this.pageTops[target] ?? 0) + offset - TOP_INSET });
    this.store.setState({ currentPage: target });
  }

  /** Called on every scroll event of the page column (after its own update): moves the peer (SS2b). */
  scrolled(): void {
    const position = this.syncPeer && !this.following ? this.scrollPosition() : null;
    if (position) this.syncPeer?.follow(position.page, position.fraction);
  }

  /** Remembers which document point is under `focus` so it stays there after zooming. */
  private captureAnchor(focus?: { x: number; y: number }): void {
    const el = this.scroller;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const clientX = focus ? focus.x - box.left : el.clientWidth / 2;
    const clientY = focus ? focus.y - box.top : el.clientHeight / 2;
    const y = el.scrollTop + clientY;
    let page = 0;
    while (page < this.pageTops.length - 1 && this.pageTops[page + 1] <= y) page++;
    const zoom = this.store.getState().zoom;
    this.zoomAnchor = {
      page,
      x: (el.scrollLeft + clientX) / zoom,
      y: (y - (this.pageTops[page] ?? 0)) / zoom,
      clientX,
      clientY,
    };
  }

  /** Called after layout with the new zoom: scrolls back to the anchor. */
  restoreZoomAnchor(): void {
    const el = this.scroller;
    const anchor = this.zoomAnchor;
    if (!el || !anchor) return;
    this.zoomAnchor = null;
    const zoom = this.store.getState().zoom;
    // A zoom keeps its point in view; with sync scrolling on it must not move the other pane (zoom is independent).
    this.following = true;
    requestAnimationFrame(() => requestAnimationFrame(() => (this.following = false)));
    el.scrollLeft = anchor.x * zoom - anchor.clientX;
    el.scrollTop = (this.pageTops[anchor.page] ?? 0) + anchor.y * zoom - anchor.clientY;
  }

  zoomTo(zoom: number, focus?: { x: number; y: number }): void {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    const { zoom: current, settings } = this.store.getState();
    if (Math.abs(clamped - current) < 0.001) {
      // Picking the zoom a fit mode currently shows must still leave that mode, or the next resize re-fits.
      if (settings.zoomMode !== "custom") this.store.getState().setZoom(current, "custom");
      return;
    }
    this.captureAnchor(focus);
    this.store.getState().setZoom(clamped, "custom");
  }

  zoomIn(): void {
    const zoom = this.store.getState().zoom;
    this.zoomTo(ZOOM_STEPS.find((z) => z > zoom + 0.001) ?? MAX_ZOOM);
  }

  zoomOut(): void {
    const zoom = this.store.getState().zoom;
    this.zoomTo([...ZOOM_STEPS].reverse().find((z) => z < zoom - 0.001) ?? MIN_ZOOM);
  }

  /** Computes and applies the zoom for auto / fit-width / fit-page. */
  applyZoomMode(mode: ViewerSettings["zoomMode"], keepAnchor = true): void {
    const state = this.store.getState();
    const sizes = this.pageSizes();
    const el = this.scroller;
    // A hidden view (e.g. the current document behind an opened version) has no size to fit.
    if (mode === "custom" || !el || el.clientWidth === 0 || sizes.length === 0) {
      if (mode === "custom") state.setZoom(state.zoom, "custom");
      return;
    }
    const { width, height } = sizes[Math.min(state.currentPage, sizes.length - 1)];
    const availableWidth = el.clientWidth - 32;
    const availableHeight = el.clientHeight - 32;
    const fitWidth = availableWidth / Math.max(...sizes.map((size) => size.width));
    const fitPage = Math.min(availableWidth / width, availableHeight / height);
    const zoom =
      mode === "fit-width" ? fitWidth : mode === "fit-page" ? fitPage : Math.min(fitWidth, 1.25);
    if (Math.abs(zoom - state.zoom) > 0.001 || state.settings.zoomMode !== mode) {
      if (keepAnchor) this.captureAnchor();
      state.setZoom(zoom, mode);
    }
  }

  // ---------------------------------------------------------------- opening

  /**
   * Opens a file, replacing the current document.
   *
   * @param keepCurrent - Called once the file is loaded, right before it replaces the document,
   *   which stays editable until then; true drops the loaded file instead.
   * @param choice - The {@link chooseFile} of a file the user chose; dropped when a newer one gets
   *   there first. Without it (host opens) the file counts as chosen now and always opens.
   */
  async open(file: InputFile, keepCurrent?: () => boolean, choice?: number): Promise<void> {
    const kind = detectFileKind(file.bytes, file.name);
    if (kind === "xfdf") {
      this.importXfdf(new TextDecoder().decode(file.bytes));
      return;
    }
    if (this.isOutdated(choice)) return;
    if (HOST_PICKABLE.has(kind)) this.claimOpen(choice);
    const keep = () => this.isOutdated(choice) || !!keepCurrent?.();
    this.store.setState({ status: "loading", loadingMessage: this.t("loading"), error: null });
    try {
      if (kind === "pdf") {
        await this.openPdfFile(file, undefined, keep);
      } else if (kind === "image") {
        await this.openImage(file, keep);
      } else if (kind === "dwg") {
        throw new Error(this.t("dwgUnsupported", { name: file.name }));
      } else if (kind === "docx" || kind === "pptx" || kind === "xlsx" || kind === "dxf") {
        this.resetDocument();
        this.runtime.officeBytes = file.bytes;
        this.store.setState({ status: "ready", mode: kind, fileName: file.name, history: null });
      } else if (kind === "text") {
        this.resetDocument();
        this.runtime.textFile = {
          ...decodeText(file.bytes),
          language: textLanguageFor(file.name) ?? "plaintext",
        };
        const { text } = this.runtime.textFile;
        this.store.setState({
          text,
          savedText: text,
          status: "ready",
          mode: "text",
          fileName: file.name,
          history: null,
          textFileId: createId(),
        });
      } else {
        throw new Error(this.t("unsupportedFile", { name: file.name }));
      }
    } catch (error) {
      if (this.isOutdated(choice)) return;
      if (error instanceof PdfPasswordError) {
        this.pendingOpen = { file, mode: "open", index: 0, keepCurrent: keep };
        this.store.setState({
          status: "empty",
          password: { fileName: file.name, incorrect: error.incorrect },
        });
        return;
      }
      this.fail(error);
    }
  }

  /** Text and Office files have no document model. */
  private isFileOpen(): boolean {
    const state = this.store.getState();
    return selectDoc(state) !== null || state.mode === "text" || isReadOnlyMode(state.mode);
  }

  private fail(error: unknown): void {
    const message =
      error instanceof ImageDecodeError
        ? this.t("heicUnsupported")
        : error instanceof Error
          ? error.message
          : String(error);
    console.error("NinoxDocumentViewer: open failed", error);
    if (this.isFileOpen()) {
      this.store.setState({ status: "ready" });
      this.store.getState().toast(message, "error");
    } else {
      this.store.setState({ status: "error", error: message });
    }
  }

  /** Retries the pending file with a password. */
  async submitPassword(password: string): Promise<void> {
    const pending = this.pendingOpen;
    if (!pending) return;
    this.store.setState({ password: null });
    if (pending.mode === "open") {
      this.store.setState({ status: "loading" });
      try {
        await this.openPdfFile(pending.file, password, pending.keepCurrent);
        if (this.pendingOpen === pending) this.pendingOpen = null;
      } catch (error) {
        // A newer file was chosen meanwhile.
        if (this.pendingOpen !== pending) return;
        if (error instanceof PdfPasswordError) {
          this.store.setState({
            status: "empty",
            password: { fileName: pending.file.name, incorrect: true },
          });
          return;
        }
        this.pendingOpen = null;
        this.fail(error);
      }
    } else {
      try {
        const before = selectDoc(this.store.getState());
        const { key } = await this.insertPdf(pending.file, pending.index, password);
        this.pendingOpen = null;
        await this.finishInsert(before, [key], 0);
      } catch (error) {
        if (error instanceof PdfPasswordError) {
          this.store.setState({ password: { fileName: pending.file.name, incorrect: true } });
          return;
        }
        this.pendingOpen = null;
        this.fail(error);
      }
    }
  }

  cancelPassword(): void {
    this.pendingOpen = null;
    this.store.setState({
      password: null,
      status: this.isFileOpen() ? "ready" : "empty",
    });
  }

  /** Numbers a file when it is chosen, so the newest choice wins whichever file loads first. */
  chooseFile(): number {
    return ++this.choices;
  }

  /**
   * Announces that a chosen file will replace the document. Older ones still loading or waiting for
   * a save, an export or a password are dropped.
   *
   * @returns False when a newer file did so before.
   */
  private claimOpen(choice = this.chooseFile()): boolean {
    if (this.isOutdated(choice)) return false;
    if (this.pendingOpen?.mode === "open") this.cancelPassword();
    this.dropPendingOpen();
    this.newestOpen = choice;
    return true;
  }

  /** Whether a newer file already opened, or started to, so this one must change nothing. */
  isOutdated(choice: number | undefined): boolean {
    return choice !== undefined && choice < this.newestOpen;
  }

  /** Forgets the file waiting to replace the document, and the open confirm about it. */
  private dropPendingOpen(): void {
    const { dialog } = this.store.getState();
    this.store.setState({ pendingOpen: null, dialog: dialog === "openAsk" ? null : dialog });
  }

  private resetDocument(): void {
    this.documentGeneration++;
    this.runtime.reset();
    this.store.getState().answerStructural(false);
    this.dropPendingOpen();
    this.store.setState({
      structuralInputs: null,
      history: null,
      savedDoc: null,
      commentDraft: null,
      textDirty: false,
      selection: null,
      selectedPageIds: [],
      editingId: null,
      currentPage: 0,
      outline: [],
      layers: [],
      embeddedFiles: [],
      signatureFields: [],
      search: { ...this.store.getState().search, matches: [], active: 0 },
      listFilters: NO_LIST_FILTERS,
    });
  }

  private startDocument(model: DocumentModel, mode: "pdf" | "image"): void {
    const { settings, readOnly, formDesign } = this.store.getState();
    const tool = restoredTool(settings.tool, settings.ribbonTab, readOnly);
    this.store.setState({
      history: { past: [], present: model, future: [] },
      savedDoc: model,
      status: "ready",
      mode,
      fileName: model.name,
      tool,
      formDesign: formDesign || isFieldTool(tool),
    });
    requestAnimationFrame(() => {
      const zoomMode = this.store.getState().settings.zoomMode;
      this.zoomAnchor = null;
      if (zoomMode !== "custom") this.applyZoomMode(zoomMode, false);
      // Not when the user already went to another page in these two frames.
      requestAnimationFrame(() => this.store.getState().currentPage === 0 && this.goToPage(0));
    });
  }

  private async loadPdf(
    file: InputFile,
    password?: string,
    existingIds: ReadonlySet<string> = new Set(),
  ): Promise<LoadedPdf> {
    this.store.setState({ loadingMessage: this.t("loadingPages") });
    const doc = await openPdf(file.bytes, password);
    const key = createId();
    let extras: Awaited<ReturnType<typeof readAnnotationExtras>> | undefined;
    try {
      extras = await readAnnotationExtras(file.bytes, password);
    } catch (error) {
      // pdf.js can open some damaged files pdf-lib can't; we only lose /NM, /Subj, /IC then.
      console.warn("NinoxDocumentViewer: reading annotation details failed", error);
    }
    const pages: PageRef[] = [];
    const annotations: Annotation[] = [];
    const fields: FormWidget[] = [];
    const formValues: Record<string, FieldValue> = {};
    const importedIds: string[] = [];
    const unnamedIds: string[] = [];
    const pageFiles: LoadedPdf["pageFiles"] = [];
    const readPage = async (i: number) => {
      const page = await doc.getPage(i);
      const [x1, y1, x2, y2] = page.view;
      const ref: PageRef = {
        id: createId(),
        source: { kind: "pdf", sourceKey: key, index: i - 1 },
        width: x2 - x1,
        height: y2 - y1,
        originX: x1,
        originY: y1,
        baseRotation: (((page.rotate % 360) + 360) % 360) as Rotation,
        rotation: 0,
      };
      const items = await page.getAnnotations({ intent: "display" });
      const files = (
        items as Array<{
          annotationType: number;
          file?: { filename: string; content: Uint8Array; description?: string };
        }>
      )
        .filter((a) => a.annotationType === AnnotationType.FILEATTACHMENT && a.file)
        .map((a) => ({
          pageIndex: i - 1,
          name: a.file!.filename,
          description: a.file!.description ?? "",
          bytes: a.file!.content,
        }));
      return {
        ref,
        files,
        imported: importPageAnnotations(items as unknown[], ref.id, ref, extras),
      };
    };
    // The worker answers requests concurrently; batches keep large files fast without flooding it.
    const BATCH = 16;
    for (let start = 1; start <= doc.numPages; start += BATCH) {
      const end = Math.min(doc.numPages, start + BATCH - 1);
      const batch = await Promise.all(
        Array.from({ length: end - start + 1 }, (_, k) => readPage(start + k)),
      );
      for (const { ref, imported, files } of batch) {
        pages.push(ref);
        pageFiles.push(...files);
        annotations.push(...imported.annotations);
        fields.push(...imported.widgets);
        Object.assign(formValues, imported.formValues);
        importedIds.push(...imported.importedIds);
        unnamedIds.push(...imported.unnamedIds);
      }
      if (doc.numPages > BATCH) {
        this.store.setState({ loadingMessage: `${this.t("loadingPages")} ${end}/${doc.numPages}` });
      }
    }
    // Ids must be unique across pages and documents; /NM values are not always.
    const taken = new Set(existingIds);
    for (let i = 0; i < annotations.length; i++) {
      if (taken.has(annotations[i].id)) {
        annotations[i] = { ...annotations[i], id: createId() };
        // A fresh id is as unrecognisable as a missing /NM for an .xfdf copy (NinoxDocumentViewerMergeXfdf gate).
        unnamedIds.push(annotations[i].id);
      }
      taken.add(annotations[i].id);
    }
    for (let i = 0; i < fields.length; i++) {
      if (taken.has(fields[i].id)) fields[i] = { ...fields[i], id: createId() };
      taken.add(fields[i].id);
    }
    // Read before `doc` may be closed below; the display copy has pdf-lib's producer.
    const info = (await doc.getMetadata().catch(() => null))?.info as
      { Producer?: unknown } | undefined;
    // pdf.js reports permissions only for encrypted files, also those with an owner password only (D-3);
    // pdf-lib's flag covers a failing pdf.js call.
    const permissions = await doc.getPermissions().catch(() => null);
    const encrypted = password !== undefined || !!extras?.encrypted || permissions !== null;
    let display = doc;
    if (importedIds.length > 0 || password !== undefined) {
      try {
        const bytes = await createDisplayPdf(file.bytes, password, importedIds);
        display = await openPdf(bytes);
        void closePdf(doc);
      } catch (error) {
        // The file still opens; pdf.js then also draws the imported annotations.
        console.warn("NinoxDocumentViewer: creating the display copy failed", error);
      }
    }
    const source: SourceFile = {
      key,
      kind: "pdf",
      name: file.name,
      mimeType: "application/pdf",
      bytes: file.bytes,
      password,
      importedIds,
      producer: typeof info?.Producer === "string" ? info.Producer : undefined,
      stableIds: extras !== undefined,
      ...skippedAnnotations(extras, importedIds),
      unnamedIds,
      encrypted,
      permissions: permissions ? [...permissions] : null,
      ...(extras?.burned.size ? { burned: extras.burned } : {}),
      openedFormValues: { ...formValues },
      openedFields: [...fields],
    };
    const foreignIds = annotations
      .filter((a) => a.sourceId !== undefined && extras?.get(a.sourceId)?.foreign)
      .map((a) => a.id);
    return {
      source,
      display,
      content: { pages, annotations, fields, formValues },
      pageFiles,
      foreignIds,
    };
  }

  /**
   * Gate inputs of a freshly loaded PDF (D-6): foreign annotations and, when an imported id is not
   * an object reference (the export would warn and reject), its source key.
   */
  private structuralParts(
    loaded: LoadedPdf,
  ): Pick<StructuralInputs, "foreignIds" | "unknownSources" | "unreadableSources"> {
    const unknown = loaded.source.importedIds.some((id) => parsePdfJsRef(id) === null);
    return {
      foreignIds: new Set(loaded.foreignIds),
      unknownSources: new Set(unknown ? [loaded.source.key] : []),
      unreadableSources: new Set(loaded.source.stableIds ? [] : [loaded.source.key]),
    };
  }

  /** Records the gate inputs of the document just opened; the signature check follows. */
  private startStructuralInputs(
    model: DocumentModel,
    source: SourceFile,
    parts?: Pick<StructuralInputs, "foreignIds" | "unknownSources" | "unreadableSources">,
  ): void {
    const pdf = source.kind === "pdf";
    this.store.setState({
      structuralInputs: {
        opened: model,
        notPdf: !pdf,
        encrypted: !!source.encrypted,
        tooLarge: source.bytes.byteLength > STRUCTURAL_MAX_BYTES,
        signed: pdf ? null : false,
        signedConfirmed: false,
        foreignIds: parts?.foreignIds ?? new Set(),
        unknownSources: parts?.unknownSources ?? new Set(),
        unreadableSources: parts?.unreadableSources ?? new Set(),
      },
    });
    if (!pdf) return;
    void isSignedPdf(source.bytes, source.password)
      // When in doubt, ask before invalidating signatures.
      .catch(() => true)
      .then((signed) => {
        const inputs = this.store.getState().structuralInputs;
        if (inputs?.opened === model)
          this.store.setState({ structuralInputs: { ...inputs, signed } });
      });
  }

  private async openPdfFile(
    file: InputFile,
    password?: string,
    keepCurrent?: () => boolean,
  ): Promise<void> {
    const loaded = await this.loadPdf(file, password);
    if (keepCurrent?.()) {
      void closePdf(loaded.display);
      return;
    }
    this.resetDocument();
    this.runtime.addSource(loaded.source, loaded.display);
    this.runtime.sourcedIds.set(
      loaded.source.key,
      new Set(loaded.content.annotations.filter((a) => a.sourceId).map((a) => a.id)),
    );
    const model: DocumentModel = {
      kind: "pdf",
      name: file.name,
      pages: loaded.content.pages,
      annotations: loaded.content.annotations,
      fields: loaded.content.fields,
      formValues: loaded.content.formValues,
      bookmarks: [],
      attachments: [],
      layerVisibility: {},
    };
    this.startStructuralInputs(model, loaded.source, this.structuralParts(loaded));
    this.startDocument(model, "pdf");
    void this.loadPdfExtras(loaded.source, loaded.display, loaded.pageFiles);
    void this.loadLayers(loaded.source.key);
  }

  /** Adds the layers of a PDF source to the layers panel. */
  private async loadLayers(sourceKey: string): Promise<void> {
    try {
      const layers = await this.runtime.readLayers(sourceKey);
      // The document may have been replaced while the layers were read.
      if (!layers || !this.runtime.sources.has(sourceKey)) return;
      this.store.setState({ layers: [...this.store.getState().layers, layers] });
    } catch (error) {
      console.warn("NinoxDocumentViewer: reading layers failed", error);
    }
  }

  /** Outline, embedded files and signature fields; loaded after the first paint. */
  private async loadPdfExtras(
    source: SourceFile,
    display: PDFDocumentProxy,
    pageFiles: LoadedPdf["pageFiles"],
  ): Promise<void> {
    try {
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
      // pdf.js 6 returns a Map and may leave `content` out; it is then fetched by id.
      const attachments = await display.getAttachments();
      const embeddedFiles: Array<{ name: string; description: string; size: number; key: string }> =
        [];
      for (const [id, a] of attachments ?? []) {
        const content = a.content ?? (await display.getAttachmentContent(id));
        if (!content) continue;
        const key = `${source.key}:${id}`;
        this.runtime.embeddedFiles.set(key, { name: a.filename, bytes: content });
        embeddedFiles.push({
          name: a.filename,
          description: a.description ?? "",
          size: content.byteLength,
          key,
        });
      }
      pageFiles.forEach((f, i) => {
        const key = `${source.key}:page-file:${i}`;
        this.runtime.embeddedFiles.set(key, { name: f.name, bytes: f.bytes });
        embeddedFiles.push({
          name: f.name,
          description: [`${this.t("page")} ${f.pageIndex + 1}`, f.description]
            .filter(Boolean)
            .join(" · "),
          size: f.bytes.byteLength,
          key,
        });
      });
      this.store.setState({ outline: outline ? await toNodes(outline) : [], embeddedFiles });
    } catch (error) {
      console.warn("NinoxDocumentViewer: reading outline or attachments failed", error);
    }
    try {
      const signatures = await readSignatureInfo(source.bytes, source.password);
      this.store.setState({ signatureFields: signatures });
    } catch (error) {
      console.warn("NinoxDocumentViewer: reading signature fields failed", error);
    }
  }

  private async imageSource(file: InputFile): Promise<{ source: SourceFile; page: PageRef }> {
    const format = detectImageFormat(file.bytes);
    if (!format) throw new Error(this.t("unsupportedFile", { name: file.name }));
    const image = await decodeImage(file.bytes, format);
    const key = createId();
    const source: SourceFile = {
      key,
      kind: "image",
      name: file.name,
      mimeType: image.mimeType,
      bytes: image.bytes,
      importedIds: [],
    };
    const page: PageRef = {
      id: createId(),
      source: { kind: "image", sourceKey: key },
      width: image.width,
      height: image.height,
      baseRotation: 0,
      rotation: 0,
    };
    return { source, page };
  }

  private async openImage(file: InputFile, keepCurrent?: () => boolean): Promise<void> {
    const { source, page } = await this.imageSource(file);
    if (keepCurrent?.()) return;
    this.resetDocument();
    this.runtime.addSource(source);
    const model: DocumentModel = {
      kind: "image",
      name: file.name,
      pages: [page],
      annotations: [],
      fields: [],
      formValues: {},
      bookmarks: [],
      attachments: [],
      layerVisibility: {},
    };
    this.startStructuralInputs(model, source);
    this.startDocument(model, "image");
  }

  /** Inserts pages from PDFs or images at a position in the current document. */
  async insertFiles(files: InputFile[], index: number): Promise<void> {
    if (this.store.getState().readOnly) return;
    const before = selectDoc(this.store.getState());
    // Ids the queued inserts take while a structural confirm is pending (D-6 hold).
    const taken = new Set(
      [...(before?.annotations ?? []), ...(before?.fields ?? [])].map((x) => x.id),
    );
    const keys: string[] = [];
    let at = index;
    for (const file of files) {
      try {
        const kind = detectFileKind(file.bytes, file.name);
        if (kind === "pdf") {
          const inserted = await this.insertPdf(file, at, undefined, taken);
          keys.push(inserted.key);
          at += inserted.count;
        } else if (kind === "image") {
          const { source, page } = await this.imageSource(file);
          this.runtime.addSource(source);
          keys.push(source.key);
          this.store
            .getState()
            .commit((d) =>
              insertPages(d, at, { pages: [page], annotations: [], fields: [], formValues: {} }),
            );
          at += 1;
        } else {
          throw new Error(this.t("unsupportedFile", { name: file.name }));
        }
      } catch (error) {
        if (error instanceof PdfPasswordError) {
          this.pendingOpen = { file, mode: "insert", index: at };
          this.store.setState({ password: { fileName: file.name, incorrect: error.incorrect } });
          return;
        }
        this.fail(error);
        return;
      }
    }
    await this.finishInsert(before, keys, at - index);
  }

  /**
   * After inserts were committed, and a structural confirm they triggered was answered (D-6 hold):
   * status, layers of the inserted PDFs and the toast, only if the inserts were applied.
   */
  private async finishInsert(
    before: DocumentModel | null,
    keys: string[],
    count: number,
  ): Promise<void> {
    const generation = this.documentGeneration;
    await this.store.getState().structuralSettled();
    // Another document was opened while the confirm was pending; its reset released the sources.
    if (generation !== this.documentGeneration) return;
    this.store.setState({ status: "ready" });
    if (selectDoc(this.store.getState()) === before) {
      for (const key of keys) this.runtime.removeSource(key);
      return;
    }
    for (const key of keys) void this.loadLayers(key);
    if (count > 0) this.store.getState().toast(this.t("pagesInserted", { count }), "success");
  }

  /**
   * Loads a PDF and commits its pages at `index`.
   *
   * @param taken - Annotation and field ids already used; the loaded ones are added.
   */
  private async insertPdf(
    file: InputFile,
    index: number,
    password?: string,
    taken?: Set<string>,
  ): Promise<{ key: string; count: number }> {
    const current = selectDoc(this.store.getState());
    const ids =
      taken ??
      new Set([...(current?.annotations ?? []), ...(current?.fields ?? [])].map((x) => x.id));
    const loaded = await this.loadPdf(file, password, ids);
    for (const x of [...loaded.content.annotations, ...loaded.content.fields]) ids.add(x.id);
    this.runtime.addSource(loaded.source, loaded.display);
    const inputs = this.store.getState().structuralInputs;
    if (inputs) {
      const parts = this.structuralParts(loaded);
      this.store.setState({
        structuralInputs: {
          ...inputs,
          foreignIds: new Set([...inputs.foreignIds, ...parts.foreignIds]),
          unknownSources: new Set([...inputs.unknownSources, ...parts.unknownSources]),
          unreadableSources: new Set([...inputs.unreadableSources, ...parts.unreadableSources]),
        },
      });
    }
    this.store.getState().commit((d) => insertPages(d, index, loaded.content));
    return { key: loaded.source.key, count: loaded.content.pages.length };
  }

  /** Inserts an empty page with the size of its neighbour. */
  insertBlankPage(index: number): void {
    const doc = selectDoc(this.store.getState());
    if (!doc) return;
    const neighbour = doc.pages[Math.max(0, Math.min(index - 1, doc.pages.length - 1))];
    const page: PageRef = {
      id: createId(),
      source: { kind: "blank" },
      width: neighbour?.width ?? 595.28,
      height: neighbour?.height ?? 841.89,
      baseRotation: 0,
      rotation: 0,
    };
    this.store
      .getState()
      .commit((d) =>
        insertPages(d, index, { pages: [page], annotations: [], fields: [], formValues: {} }),
      );
  }

  /** Lets the user pick a file and opens it (or hands it to the host, see {@link openLocal}). */
  async pickAndOpen(): Promise<void> {
    if (this.picking) return;
    const accept = `.pdf,.docx,.pptx,.xlsx,.dxf,image/*,.heic,.heif,${TEXT_FILE_ACCEPT}`;
    // The host only gets files the viewer can show: no .dwg (only explained) or .xfdf (imported).
    const files = await this.platform.pickFiles(
      this.pickHandler ? accept : `${accept},.dwg,.xfdf`,
      false,
    );
    if (files[0]) await this.openLocal(files[0]);
  }

  /**
   * Opens a file the user chose (picker or drop). With a host `onPickFile` the file is checked and
   * handed to the host instead: an unsupported one shows `unsupportedFile`; a supported one shows
   * the loading state until the host's promise settles, then the open file or the start page again.
   * Picks and drops meanwhile are ignored. With unsaved changes the open confirm asks first; an
   * XFDF is merged into the document, not replacing it, so it never asks.
   *
   * @param discarded - State the user agreed to discard; edits made after it are asked about again.
   */
  async openLocal(file: File, discarded?: ViewerState, choice = this.chooseFile()): Promise<void> {
    if (this.picking || this.closed) return;
    try {
      // The first 1024 bytes tell the kind (detectFileKind); only text or not takes the whole file.
      const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
      const headKind = detectFileKind(head, file.name);
      const whole =
        headKind === "text" || headKind === "unknown" ? await readFile(file) : undefined;
      if (this.picking) return;
      const start = whole?.bytes ?? head;
      // An imported XFDF, or a file that cannot be opened, leaves files chosen before it waiting.
      if (this.canReplace(start, file.name) && !this.claimOpen(choice)) return;
      if (this.askBeforeReplacing(file, start, discarded)) return;
      const handler = this.pickHandler;
      if (!handler) {
        const input = whole ?? (await readFile(file));
        // Asked again after each wait: the document stays editable until it is replaced.
        const ask = () => this.askBeforeReplacing(file, input.bytes, discarded);
        if (!this.isOutdated(choice) && !ask()) await this.open(input, ask, choice);
        return;
      }
      // Before the lock, which would turn away a file that waits for a save.
      if (!this.canReplace(start, file.name)) {
        throw new Error(this.t("unsupportedFile", { name: file.name }));
      }
      this.picking = true;
      try {
        const { bytes, name } = whole ?? (await readFile(file));
        if (this.isOutdated(choice)) return;
        if (this.askBeforeReplacing(file, bytes, discarded)) return;
        this.store.setState({ status: "loading", loadingMessage: this.t("loading"), error: null });
        try {
          await handler({ name, bytes, type: file.type });
        } catch {
          // The host reports its own errors (AC8 of the upload spec); the start page allows a retry.
        }
        // The host can have opened a document meanwhile, which stays.
        if (!this.isOutdated(choice))
          this.store.setState({
            status: this.isFileOpen() ? "ready" : "empty",
            loadingMessage: "",
          });
      } finally {
        this.picking = false;
      }
    } catch (error) {
      // Also a file that was moved or deleted before it was read.
      if (!this.isOutdated(choice)) this.fail(error);
    }
  }

  private canReplace(bytes: Uint8Array, name: string): boolean {
    // By content an .xfdf-named PDF passes, but the host would store it as annotations.
    if (this.pickHandler && /\.xfdf$/i.test(name)) return false;
    return HOST_PICKABLE.has(detectFileKind(bytes, name));
  }

  /**
   * Shows the open confirm when `file` would replace unsaved changes other than `discarded`. A file
   * that cannot be shown is only reported, as opening it could close the document.
   *
   * @returns True when the document stays, for now or for good.
   */
  private askBeforeReplacing(file: File, bytes: Uint8Array, discarded?: ViewerState): boolean {
    this.store.getState().commentDraft?.commit();
    const state = this.store.getState();
    const agreed =
      discarded?.textFileId === state.textFileId &&
      discarded.text === state.text &&
      discarded.history?.present === state.history?.present;
    if (agreed || !selectDirty(state)) return false;
    const kind = detectFileKind(bytes, file.name);
    if (kind === "xfdf" && !this.pickHandler) return false;
    if (!this.canReplace(bytes, file.name)) {
      const message = this.t(kind === "dwg" ? "dwgUnsupported" : "unsupportedFile", {
        name: file.name,
      });
      state.toast(message, "error");
      return true;
    }
    this.store.setState({ status: "ready", pendingOpen: file, dialog: "openAsk" });
    return true;
  }

  /**
   * Opens the file of the open confirm after the document was saved, unless that was cancelled or
   * another file was chosen meanwhile.
   *
   * @param discarded - See {@link openLocal}.
   */
  async openPending(file: File, discarded?: ViewerState): Promise<void> {
    if (this.store.getState().pendingOpen !== file) return;
    this.store.setState({ pendingOpen: null });
    // Still the newest that got this far, but a file chosen meanwhile can be on its way.
    await this.openLocal(file, discarded, this.newestOpen);
  }

  async pickAndInsert(index: number): Promise<void> {
    const files = await this.platform.pickFiles(".pdf,image/*,.heic,.heif", true);
    if (files.length > 0) await this.insertFiles(await Promise.all(files.map(readFile)), index);
  }

  // ---------------------------------------------------------------- XFDF

  /**
   * Imports annotations and field values from XFDF text.
   *
   * @param force - Also in read-only mode (the host's stored annotations).
   * @returns True when the XFDF parsed without error and without warnings, and merging it into the
   *   first PDF cannot duplicate annotations (see {@link SourceFile.skippedNames}).
   */
  importXfdf(xml: string, force = false): boolean {
    const state = this.store.getState();
    const doc = selectDoc(state);
    if (!doc) return false;
    try {
      const result = parseXfdf(xml, doc.pages, doc.fields);
      // LC9: a stamp the PDF already shows drawn (a half-failed save, an old client) is not shown twice.
      const burned = this.firstSource()?.burned;
      if (burned) result.annotations = result.annotations.filter((a) => !burned.has(a.id));
      const deleted = new Set(result.deletedIds);
      const incoming = new Map(result.annotations.map((a) => [a.id, a]));
      state.commit((d) => {
        // Same name = same annotation (XFDF modify semantics): replace it.
        let next: DocumentModel = {
          ...d,
          annotations: d.annotations.filter((a) => !incoming.has(a.id) && !deleted.has(a.id)),
        };
        next = addAnnotations(next, result.annotations);
        for (const [name, value] of Object.entries(result.formValues))
          next = setFormValue(next, name, value);
        return next;
      }, force);
      state.toast(
        this.t("xfdfImported", { count: result.annotations.length }) +
          (result.warnings.length > 0
            ? ` · ${this.t("xfdfWarnings", { count: result.warnings.length })}`
            : ""),
        "success",
      );
      if (result.warnings.length > 0)
        console.warn("NinoxDocumentViewer: XFDF import notes", result.warnings);
      return result.warnings.length === 0 && !mayDuplicate(result, this.firstSource());
    } catch (error) {
      state.toast(error instanceof Error ? error.message : String(error), "error");
      return false;
    }
  }

  /**
   * Serializes the annotations and field values as XFDF, with a `<delete>` for every annotation
   * loaded from the PDF that is no longer in the document.
   *
   * @param withoutStamps - Leaves out stamps and signatures (they were burned into an image, LC9).
   */
  exportXfdf(withoutStamps = false): string {
    const doc = selectDoc(this.store.getState());
    if (!doc) return "";
    const present = new Set(doc.annotations.map((a) => a.id));
    const deleted = [...this.runtime.sourcedIds.values()]
      .flatMap((ids) => [...ids])
      .filter((id) => !present.has(id));
    const annotations = withoutStamps
      ? doc.annotations.filter((a) => !isBurnableStamp(a))
      : doc.annotations;
    return serializeXfdf({ ...doc, annotations }, deleted);
  }

  async downloadXfdf(): Promise<void> {
    const doc = selectDoc(this.store.getState());
    if (!doc) return;
    await this.platform.saveFile(
      this.exportXfdf(),
      withExtension(doc.name, "xfdf"),
      "application/vnd.adobe.xfdf",
    );
  }

  /**
   * Saves edited text under the open file's name, keeping its line endings and byte order mark.
   *
   * @param text - Current text with `\n` line endings.
   */
  async saveText(text: string): Promise<void> {
    const file = this.runtime.textFile;
    if (!file) return;
    await this.platform.saveFile(
      encodeText(text, file),
      this.store.getState().fileName,
      "text/plain;charset=utf-8",
    );
  }

  /**
   * The current text encoded like the open file (UTF-8, its byte order mark and dominant line ending; LT13).
   *
   * @returns The file contents, or no bytes when no text file is open.
   */
  exportText(): Uint8Array {
    const file = this.runtime.textFile;
    return file ? encodeText(this.store.getState().text, file) : new Uint8Array(0);
  }

  /**
   * Saves a file through the platform adapter (a download in browsers).
   *
   * @param bytes - File contents.
   * @param name - Suggested file name.
   * @param mimeType - MIME type.
   */
  async saveFile(bytes: Uint8Array, name: string, mimeType: string): Promise<void> {
    await this.platform.saveFile(bytes, name, mimeType);
  }

  /**
   * Prints page images with the platform's print dialog, each page fitted to the paper.
   *
   * @param pages - Encoded page images and their size in points.
   */
  async printImages(
    pages: Array<{ blob: Blob; widthPt: number; heightPt: number }>,
  ): Promise<void> {
    const urls = pages.map((p) => URL.createObjectURL(p.blob));
    try {
      await this.platform.print({
        pages: pages.map((p, i) => ({ url: urls[i], widthPt: p.widthPt, heightPt: p.heightPt })),
        orientation: "auto",
        scaling: "fit",
      });
    } finally {
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 120_000);
    }
  }

  async pickXfdf(): Promise<void> {
    const files = await this.platform.pickFiles(".xfdf,.xml", false);
    if (files[0]) this.importXfdf(await files[0].text());
  }

  // ---------------------------------------------------------------- export & print

  /** Builds a PDF from the current document, or from `doc` when given. */
  async buildPdf(options: PdfExportOptions, doc = selectDoc(this.store.getState())) {
    if (!doc) throw new Error("No document");
    return buildPdf(doc, this.runtime.sources, options, browserFontProvider);
  }

  /**
   * The opened document as the host stores it: every page, form fields unchanged, no protection, the
   * source's Info title and author and the layer state it was opened with. Annotations are embedded
   * ("include") or drawn into the pages ("flatten", EF13); a flattened image comes back as its page
   * raster in its own format (PNG, or JPEG for `.jpg`/`.jpeg`) at native pixels. "burnStamps" (LC9) draws
   * stamps and signatures only: into the PDF next to the other embedded annotations, or into the image raster.
   * `protection` encrypts the PDF ("Protect document…", sign-record P3). Rejects on any export warning.
   */
  async hostExport(
    annotations: "include" | "flatten" | "burnStamps",
    protection: PdfProtection | null = null,
  ): Promise<Uint8Array> {
    const doc = selectDoc(this.store.getState());
    if (!doc) throw new Error("No document");
    // LC10: this export carries no protection, so drawing into a protected PDF would strip its encryption.
    if (annotations !== "include" && doc.kind === "pdf" && this.firstSource()?.encrypted)
      throw new Error("A protected PDF cannot be flattened");
    // An image's other annotations stay in its .xfdf, so only its stamps are drawn.
    const stampsOnly = doc.kind === "image" && annotations === "burnStamps";
    const { bytes, warnings } = await this.buildPdf(
      {
        version: "1.7",
        pageIndices: doc.pages.map((_, i) => i),
        annotations: stampsOnly ? "flatten" : annotations,
        flattenForms: false,
        protection,
        // Empty: the source's Info title and author are kept.
        title: "",
        author: "",
      },
      // Every open starts without overrides: the file's own layer state. Every export re-derives
      // from the opened source, so stamps burned by an earlier save of this session are drawn once.
      {
        ...doc,
        layerVisibility: {},
        ...(stampsOnly && { annotations: doc.annotations.filter(isBurnableStamp) }),
      },
    );
    if (warnings.length > 0)
      throw new Error(`Export warnings: ${warnings.map((w) => w.message).join("; ")}`);
    if (annotations === "include" || doc.kind !== "image") return bytes;
    const jpeg = /\.(jpe?g|jfif)$/i.test(this.store.getState().fileName);
    // Image pages are created one point per pixel, so 72 dpi gives the native size.
    const [page] = await rasterizePdf(bytes, {
      dpi: 72,
      mimeType: jpeg ? "image/jpeg" : "image/png",
      quality: 0.92,
      background: jpeg,
    });
    return new Uint8Array(await page.blob.arrayBuffer());
  }

  /**
   * LC8: page 1 of `doc` (the state as last loaded or saved) as a JPEG data URL of at most 6 000
   * characters, longest side 96 px. Undefined for text and other modes, for a PDF opened with a
   * password (the version list is plaintext), and when it cannot be made.
   */
  async versionThumbnail(doc: DocumentModel | null): Promise<string | undefined> {
    const { mode } = this.store.getState();
    try {
      let pdf: Uint8Array | null = null;
      if ((mode === "pdf" || mode === "image") && doc && doc.pages.length > 0) {
        if (this.firstSource()?.password !== undefined) return undefined;
        ({ bytes: pdf } = await this.buildPdf(
          {
            version: "1.7",
            pageIndices: [0],
            annotations: "flatten",
            flattenForms: false,
            protection: null,
            title: "",
            author: "",
          },
          { ...doc, layerVisibility: {} },
        ));
      } else if (isOfficeMode(mode)) {
        pdf = (await this.runtime.officeFirstPagePdf?.()) ?? null;
      }
      if (!pdf) return undefined;
      // A detailed page can exceed the cap at 0.6; one coarser encoding before giving up.
      for (const quality of [0.6, 0.4]) {
        const [page] = await rasterizePdf(pdf, {
          dpi: 72,
          longestSide: 96,
          mimeType: "image/jpeg",
          quality,
          background: true,
        });
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(page.blob);
        });
        if (url.length <= 6000)
          return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(url) ? url : undefined;
      }
      return undefined;
    } catch (error) {
      console.warn("NinoxDocumentViewer: the version thumbnail could not be made", error);
      return undefined;
    }
  }

  /** The source of the first opened file (the one `buildPdf` edits in place for PDFs). */
  firstSource(): SourceFile | undefined {
    return this.runtime.sources.values().next().value;
  }

  /**
   * The open PDF does not allow printing (sign-record PR1): pdf.js flag PRINT (4) is missing. Only
   * that flag counts; low-resolution-only printing is printing (D17). Host prop `allowPrint={false}`
   * denies it in every mode.
   */
  printDenied(): boolean {
    const source = this.firstSource();
    const { allowPrint, mode } = this.store.getState();
    return (
      !allowPrint || (mode === "pdf" && !!source?.permissions && !source.permissions.includes(4))
    );
  }

  /**
   * Whether the annotations can be written into the opened PDF without losing anything: a PDF
   * without password and signed signatures, its pages unchanged, its annotation ids stable.
   */
  async canEmbedAnnotations(): Promise<boolean> {
    const doc = selectDoc(this.store.getState());
    const source = this.firstSource();
    if (!doc || doc.kind !== "pdf" || source?.kind !== "pdf") return false;
    // Rewriting an encrypted file would drop its encryption (D-3).
    if (source.password !== undefined || source.encrypted || !source.stableIds) return false;
    // Rewriting an annotation with foreign detail would change how it looks (D-5).
    const foreign = this.store.getState().structuralInputs?.foreignIds;
    if (doc.annotations.some((a) => !a.flatten && foreign?.has(a.id))) return false;
    const pageCount = this.runtime.pdfDocs.get(source.key)?.numPages;
    const pagesAsOpened =
      doc.pages.length === pageCount &&
      doc.pages.every(
        (p, i) =>
          p.rotation === 0 &&
          p.source.kind === "pdf" &&
          p.source.sourceKey === source.key &&
          p.source.index === i,
      );
    if (!pagesAsOpened) return false;
    try {
      // Read here: the store's signatureFields are filled only after open resolved, and list AcroForm fields only.
      return !(await isSignedPdf(source.bytes, source.password));
    } catch {
      return false;
    }
  }

  /** Runs an export and saves the result. Returns warnings to show. */
  async exportDocument(request: ExportRequest): Promise<string[]> {
    if (request.format === "pdf") {
      const source = this.firstSource();
      // PR4: an encrypted PDF keeps its protection; the dialog's own protection is disabled then.
      const options =
        this.store.getState().mode === "pdf" && source?.encrypted
          ? { ...request.options, protection: sourceProtection(source) }
          : request.options;
      // Shortcuts such as undo still change the document while the export runs.
      const written = this.store.getState();
      const generation = this.documentGeneration;
      const { bytes, warnings } = await this.buildPdf(options);
      await this.platform.saveFile(
        bytes,
        withExtension(request.fileName, "pdf"),
        "application/pdf",
      );
      if (generation === this.documentGeneration) this.store.getState().markSaved(written);
      return warnings.map((w) => w.message);
    }
    // PR4: images are as good as a print, so the controller refuses them too (security pass S1).
    if (this.printDenied()) throw new Error(this.t("printDenied"));
    const { bytes, warnings } = await this.buildPdf({
      ...request.options,
      version: "1.7",
      protection: null,
      annotations: request.options.annotations === "exclude" ? "exclude" : "flatten",
      flattenForms: true,
    });
    const mimeType = request.format === "png" ? "image/png" : "image/jpeg";
    const extension = request.format === "png" ? "png" : "jpg";
    const pages = await rasterizePdf(bytes, {
      dpi: request.dpi,
      mimeType,
      quality: request.quality,
      background: request.format === "jpeg",
    });
    if (pages.length === 1) {
      await this.platform.saveFile(
        new Uint8Array(await pages[0].blob.arrayBuffer()),
        withExtension(request.fileName, extension),
        mimeType,
      );
    } else {
      const files: Record<string, Uint8Array> = {};
      const stem = withExtension(request.fileName, "x").slice(0, -2);
      const digits = String(pages.length).length;
      for (let i = 0; i < pages.length; i++) {
        files[`${stem}-${String(i + 1).padStart(digits, "0")}.${extension}`] = new Uint8Array(
          await pages[i].blob.arrayBuffer(),
        );
      }
      await this.platform.saveFile(
        zipSync(files, { level: 0 }),
        withExtension(request.fileName, "zip"),
        "application/zip",
      );
    }
    return warnings.map((w) => w.message);
  }

  /** Renders pages and opens the browser's print dialog, or hands the PDF to the host's printer. */
  async print(
    request: PrintRequest,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    if (this.printDenied()) throw new Error(this.t("printDenied"));
    const state = this.store.getState();
    const { bytes } = await this.buildPdf({
      version: "1.7",
      pageIndices: request.pageIndices,
      annotations: request.annotations === "exclude" ? "exclude" : "flatten",
      flattenForms: true,
      protection: null,
      title: state.fileName,
      author: state.settings.author,
    });
    if (this.platform.printPdf) {
      await this.platform.printPdf(bytes, withExtension(state.fileName, "pdf"));
      return;
    }
    const pages = await rasterizePdf(bytes, {
      dpi: 150,
      mimeType: "image/png",
      quality: 1,
      background: true,
      onProgress,
    });
    const urls = pages.map((p) => URL.createObjectURL(p.blob));
    try {
      await this.platform.print({
        pages: pages.map((p, i) => ({ url: urls[i], widthPt: p.widthPt, heightPt: p.heightPt })),
        orientation: request.orientation,
        scaling: request.scaling,
      });
    } finally {
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 120_000);
    }
  }

  // ---------------------------------------------------------------- attachments

  async downloadEmbedded(key: string): Promise<void> {
    const file =
      this.runtime.embeddedFiles.get(key) ??
      (() => {
        const source = this.runtime.sources.get(key);
        return source ? { name: source.name, bytes: source.bytes } : undefined;
      })();
    if (file) await this.platform.saveFile(file.bytes, file.name, "application/octet-stream");
  }

  async attachFiles(): Promise<void> {
    const files = await this.platform.pickFiles("*/*", true);
    const before = selectDoc(this.store.getState());
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const key = createId();
      this.runtime.sources.set(key, {
        key,
        kind: "file",
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        bytes,
        importedIds: [],
      });
      this.store.getState().commit((d) =>
        addAttachment(d, {
          id: createId(),
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          description: "",
          relationship: "Supplement",
          sourceKey: key,
          createdAt: new Date().toISOString(),
        }),
      );
    }
    await this.store.getState().structuralSettled();
    if (selectDoc(this.store.getState()) !== before)
      this.store.getState().toast(this.t("attachmentAdded"), "success");
  }

  // ---------------------------------------------------------------- search

  async search(term: string, options: SearchOptions): Promise<void> {
    const token = ++this.searchToken;
    const state = this.store.getState();
    const doc = selectDoc(state);
    state.setSearch({ term, options, running: true });
    if (!doc || term.trim() === "") {
      state.setSearch({ matches: [], active: 0, running: false });
      return;
    }
    const texts: string[] = [];
    for (const page of doc.pages) {
      texts.push((await this.runtime.getPageText(page)).text);
      if (token !== this.searchToken) return;
    }
    const matches = findMatches(texts, term, options);
    const current = this.store.getState().currentPage;
    const first = Math.max(
      0,
      matches.findIndex((m) => m.pageIndex >= current),
    );
    this.store.getState().setSearch({ matches, active: first, running: false });
    if (matches.length > 0) this.revealMatch(first);
  }

  /** Moves to the next (+1) or previous (-1) match. */
  stepMatch(direction: 1 | -1): void {
    const { search } = this.store.getState();
    if (search.matches.length === 0) return;
    const active = (search.active + direction + search.matches.length) % search.matches.length;
    this.store.getState().setSearch({ active });
    this.revealMatch(active);
  }

  private revealMatch(index: number): void {
    const match = this.store.getState().search.matches[index];
    if (!match) return;
    const el = this.scroller;
    const top = this.pageTops[match.pageIndex] ?? 0;
    if (el && (top > el.scrollTop + el.clientHeight || top + 100 < el.scrollTop))
      this.goToPage(match.pageIndex);
  }

  // ---------------------------------------------------------------- persistence

  /** Restores saved signatures and stamps, and the workspace stamps when the host shares them. */
  async loadLibrary(): Promise<void> {
    await this.readLocalLibrary();
    if (this.store.getState().workspaceStamps) await this.reloadLibrary("workspace-stamps");
  }

  /**
   * The signatures/stamps read while it runs, and after it failed; the host file opens before it
   * finishes. A save waits for it (see saveLibrary). Cleared once the read succeeded.
   */
  private libraryRead: Promise<void> | null = null;

  private readLocalLibrary(): Promise<void> {
    const read = this.readLibrary().then(() => {
      if (this.libraryRead === read) this.libraryRead = null;
    });
    return (this.libraryRead = read);
  }

  private async readLibrary(): Promise<void> {
    if (!this.storage) return;
    const [signatures, stamps] = await Promise.all([
      this.storage.get("library:signatures"),
      this.storage.get("library:stamps"),
    ]);
    this.store.setState({
      library: {
        ...this.store.getState().library,
        signatures: sanitizeLibrary(signatures),
        stamps: sanitizeLibrary(stamps),
      },
    });
  }

  private async reloadLibrary(list: LibraryList): Promise<void> {
    const items = sanitizeLibrary(await this.storage?.get(`library:${list}`));
    this.store.setState({ library: { ...this.store.getState().library, [list]: items } });
  }

  /**
   * Replaces a library list and stores it. The workspace stamps are reloaded from storage after
   * the write (the host merges with the current shared list); a rejected workspace write shows an
   * error and restores the stored list.
   *
   * @returns false when the workspace write was rejected, true otherwise.
   */
  async saveLibrary(list: LibraryList, items: LibraryItem[]): Promise<boolean> {
    // Built from a library that was not loaded yet: lay the items onto the loaded one, so a write
    // never replaces the stored (or server) list with only the new items.
    if (this.libraryRead) {
      try {
        // A failed read is tried once more; without a loaded list nothing is written.
        await this.libraryRead.catch(() => this.readLocalLibrary());
      } catch (error) {
        console.error("NinoxDocumentViewer: library not saved, it could not be read", error);
        return false;
      }
      items = mergeLibrary(this.store.getState().library[list], items);
    }
    this.store.setState({ library: { ...this.store.getState().library, [list]: items } });
    if (list !== "workspace-stamps") {
      await this.storage?.set(`library:${list}`, items);
      return true;
    }
    let saved = true;
    try {
      await this.storage?.set(`library:${list}`, items);
    } catch (error) {
      console.error("NinoxDocumentViewer: workspace stamps not saved", error);
      this.store.getState().toast(this.t("workspaceStampsSaveFailed"), "error");
      saved = false;
    }
    await this.reloadLibrary(list).catch((error: unknown) =>
      console.warn("NinoxDocumentViewer: workspace stamps not reloaded", error),
    );
    return saved;
  }

  /** Saves settings shortly after the last change. */
  persistSettings(settings: ViewerSettings): void {
    clearTimeout(this.settingsTimer);
    this.pendingSettings = settings;
    this.settingsTimer = setTimeout(() => this.flushSettings(), 300);
  }

  /** Writes pending settings now, e.g. when the page is hidden or closed. */
  flushSettings(): void {
    clearTimeout(this.settingsTimer);
    const settings = this.pendingSettings;
    this.pendingSettings = null;
    if (!settings) return;
    void this.storage?.set(SETTINGS_KEY, settings).catch((error: unknown) => {
      console.warn("NinoxDocumentViewer: saving settings failed", error);
    });
  }

  /** Converts error objects from export into a user-facing message. */
  describeError(error: unknown): string {
    if (error instanceof ExportError && error.code === "PDFA_ENCRYPTION")
      return this.t("pdfaNoProtection");
    if (error instanceof ExportError && error.code === "PROTECTION_VERSION")
      return this.t("pdf14NoProtection");
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Reads a browser `File` into memory.
 *
 * @param file - File from an input or drop.
 * @returns Bytes and name.
 */
export async function readFile(file: File): Promise<InputFile> {
  return { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name };
}
