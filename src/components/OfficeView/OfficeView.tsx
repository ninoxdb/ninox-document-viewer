import { FileText, Loader2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cloneWithCanvasImages } from "../../lib/dom/cloneWithCanvasImages.browser";
import { DocxRenderError } from "../../lib/docx/errors";
import { PX_PER_PT } from "../../lib/docx/pageGeometry";
import { withExtension } from "../../lib/fileType";
import { StatusBar } from "../Chrome/StatusBar";
import {
  CloseButton,
  FullscreenButton,
  InfoButton,
  MainMenu,
  VersionsButton,
} from "../Chrome/MainMenu";
import { useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";

/** A rendered page or slide with its paper size. */
export interface OfficePage {
  element: HTMLElement;
  widthPt: number;
  heightPt: number;
}

/** A named group of pages, e.g. a worksheet. */
export interface OfficeSection {
  name: string;
  /** Index of the section's first page. */
  firstPage: number;
}

/** What an Office renderer produced. */
export interface OfficeRenderResult {
  pages: OfficePage[];
  /** Named page groups to jump between (worksheets); omitted for documents without them. */
  sections?: OfficeSection[];
  /** Releases resources held by the rendered pages. */
  dispose?(): void;
}

/** Props of {@link OfficeView}. */
export interface OfficeViewProps {
  /** Text of the read-only badge, e.g. "Word document — read only". */
  badge: string;
  /** Renders the file into the container; must be stable across renders. */
  render(bytes: Uint8Array, container: HTMLElement): Promise<OfficeRenderResult>;
  /** Padding around and gap between pages, in CSS pixels at zoom 1. */
  pageGutter: number;
  /** Progress text while converting to PDF. */
  progressLabel(done: number, total: number): string;
  /** Extra CSS for the print document; receives the rendered pages. */
  printCss(pages: OfficePage[]): string;
  /** Class of the element the pages are rendered into. */
  containerClassName: string;
  /** Label of the section picker, shown when the renderer returns sections. */
  sectionLabel?: string;
}

/**
 * Read-only view of a rendered Office document (DOCX, PPTX or XLSX) with page navigation, zoom,
 * PDF export, printing and "annotate as PDF". Workbooks also get a picker to jump to a worksheet.
 *
 * @param props - See {@link OfficeViewProps}.
 * @returns The view.
 */
export function OfficeView({
  badge,
  render,
  pageGutter,
  progressLabel,
  printCss,
  containerClassName,
  sectionLabel,
}: OfficeViewProps) {
  const { runtime, controller, store, t, titleBar, allowSave } = useViewer();
  const fileName = useViewerState((s) => s.fileName);
  const zoom = useViewerState((s) => s.zoom);
  const zoomMode = useViewerState((s) => s.settings.zoomMode);
  const currentPage = useViewerState((s) => s.currentPage);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pageTopsRef = useRef<number[]>([]);
  const [pages, setPages] = useState<OfficePage[] | null>(null);
  const [sections, setSections] = useState<OfficeSection[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const toPdfRef = useRef<(subset: OfficePage[], scale: number) => Promise<Uint8Array | null>>(
    async () => null,
  );

  useEffect(() => {
    const container = containerRef.current;
    const bytes = runtime.officeBytes;
    if (!container || !bytes) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    // A fresh target per run, so a superseded render that finishes late cannot touch the pages
    // of the current one.
    const target = document.createElement("div");
    container.replaceChildren(target);
    setPages(null);
    setSections([]);
    setError(null);
    const rendered = render(bytes, target);
    // LC8: the version thumbnail waits for the rendering.
    runtime.setOfficeFirstPagePdf(async () => {
      const { pages: all } = await rendered;
      return toPdfRef.current(all.slice(0, 1), 1);
    });
    rendered.then(
      (result) => {
        dispose = result.dispose;
        if (cancelled) dispose?.();
        else {
          setPages(result.pages);
          setSections(result.sections ?? []);
        }
      },
      (e: unknown) => !cancelled && setError(e instanceof Error ? e : new Error(String(e))),
    );
    return () => {
      cancelled = true;
      runtime.setOfficeFirstPagePdf(null);
      dispose?.();
      target.remove();
    };
  }, [runtime, runtime.officeBytes, render]);

  const updateCurrentPage = useCallback(() => {
    const el = scrollerRef.current;
    const tops = pageTopsRef.current;
    if (!el || tops.length === 0) return;
    const center = el.scrollTop + el.clientHeight / 3;
    let current = 0;
    while (current < tops.length - 1 && tops[current + 1] <= center) current++;
    if (store.getState().currentPage !== current) store.setState({ currentPage: current });
  }, [store]);

  // Page positions depend on the zoom; measure them before paint so the controller can keep the
  // point under the pointer in place and navigate to pages.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !pages) return;
    const origin = el.getBoundingClientRect().top - el.scrollTop;
    pageTopsRef.current = pages.map((p) => p.element.getBoundingClientRect().top - origin);
    // A page's footprint includes its gutter, so fit width / fit page leave it visible.
    const sizes = pages.map((p) => ({
      width: p.widthPt * PX_PER_PT + 2 * pageGutter,
      height: p.heightPt * PX_PER_PT + 2 * pageGutter,
    }));
    controller.registerScroller(el, pageTopsRef.current, sizes);
    controller.restoreZoomAnchor();
    updateCurrentPage();
  }, [pages, zoom, pageGutter, controller, updateCurrentPage]);

  useEffect(() => () => controller.registerScroller(null, []), [controller]);

  // Applies fit width / fit page once the pages are rendered and keeps it when the size changes.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !pages) return;
    const observer = new ResizeObserver(() => {
      // Read the mode now, not from the closure: a callback queued before the user picked a
      // zoom level would otherwise re-apply the previous fit mode.
      const mode = store.getState().settings.zoomMode;
      if (mode !== "custom") controller.applyZoomMode(mode);
      updateCurrentPage();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pages, zoomMode, store, controller, updateCurrentPage]);

  /** The rendered pages (or `subset` of them, e.g. page 1 for the version thumbnail, LC8) as a PDF. */
  const toPdf = async (subset = pages, scale = 2): Promise<Uint8Array | null> => {
    if (!subset) return null;
    const { docxPagesToPdf } = await import("../../lib/docx");
    // The rasterizer measures layout; CSS zoom would distort it, so render at 100 % meanwhile.
    const zoomBox = containerRef.current?.parentElement;
    const previous = zoomBox?.style.getPropertyValue("zoom") ?? "";
    zoomBox?.style.setProperty("zoom", "1");
    try {
      return await docxPagesToPdf(
        subset.map((p) => p.element),
        {
          scale,
          title: fileName,
          onProgress:
            subset === pages
              ? (done: number, total: number) => setProgress(progressLabel(done, total))
              : undefined,
        },
      );
    } finally {
      zoomBox?.style.setProperty("zoom", previous);
    }
  };
  useEffect(() => {
    toPdfRef.current = toPdf;
  });

  const run = async (action: (bytes: Uint8Array) => Promise<void>) => {
    try {
      const bytes = await toPdf();
      if (bytes) await action(bytes);
    } catch (e) {
      store.getState().toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setProgress(null);
    }
  };

  const exportPdf = () =>
    void run((bytes) =>
      import("../../lib/platform/browserPlatform.browser").then(({ browserPlatform }) =>
        browserPlatform.saveFile(bytes, withExtension(fileName, "pdf"), "application/pdf"),
      ),
    );

  // Prints the HTML rendering itself, so text stays vector and selectable in "Save as PDF".
  const print = () => {
    // A host with its own print engine (apps) gets the PDF conversion instead.
    const { platform } = controller;
    if (platform.printPdf) {
      void run((bytes) => platform.printPdf!(bytes, withExtension(fileName, "pdf")));
      return;
    }
    const container = containerRef.current;
    if (!container || !pages) return;
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.append(frame);
    const doc = frame.contentDocument;
    if (!doc || !frame.contentWindow) return;
    // Imported nodes, never re-parsed HTML: the pages hold document-controlled text.
    doc.title = fileName;
    const style = doc.createElement("style");
    style.textContent = `@page{margin:0}body{margin:0}section{box-shadow:none!important;margin:0!important;break-after:page}${printCss(pages)}`;
    doc.head.append(style);
    doc.body.replaceChildren(
      ...Array.from(cloneWithCanvasImages(container).childNodes, (node) =>
        doc.importNode(node, true),
      ),
    );
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60_000);
  };

  // The section the current page belongs to: the last one starting at or before it.
  const currentSection = sections.reduce(
    (found, section, index) => (section.firstPage <= currentPage ? index : found),
    0,
  );

  // Layout effect: a passive one runs after paint, so a key pressed right after the pages
  // appear would still call the previous render's `print`, which sees no pages.
  useLayoutEffect(() => {
    runtime.setOfficeActions({ exportPdf, print });
    return () => runtime.setOfficeActions(null);
  });

  return (
    <div className="ndv-docx">
      <div className="ndv-docx-bar">
        {!titleBar && <MainMenu />}
        <span className="ndv-docx-badge">
          <FileText size={16} aria-hidden="true" /> {badge}
        </span>
        {pages && sections.length > 0 && (
          <select
            className="ndv-docx-sections"
            aria-label={sectionLabel}
            data-tooltip={sectionLabel}
            value={currentSection}
            onChange={(e) => controller.goToPage(sections[Number(e.target.value)].firstPage)}
          >
            {sections.map((section, index) => (
              <option key={index} value={index}>
                {section.name}
              </option>
            ))}
          </select>
        )}
        {progress && (
          <span className="ndv-docx-progress" aria-live="polite">
            <Loader2 size={14} className="ndv-spin" /> {progress}
          </span>
        )}
        {allowSave && (
          <IconButton
            label={t("exportPdf")}
            text={t("exportPdf")}
            icon={<FileText size={16} />}
            disabled={!pages || progress !== null}
            onClick={exportPdf}
          />
        )}
        <IconButton
          className="ndv-btn-primary"
          label={t("openAsPdf")}
          text={t("openAsPdf")}
          icon={<FileText size={16} />}
          disabled={!pages || progress !== null}
          onClick={() => {
            const choice = controller.chooseFile();
            void run((bytes) =>
              controller.open({ bytes, name: withExtension(fileName, "pdf") }, undefined, choice),
            );
          }}
        />
        {!titleBar && (
          <>
            <VersionsButton />
            <InfoButton />
            <FullscreenButton />
            <CloseButton />
          </>
        )}
      </div>
      {error && (
        <p className="ndv-error" role="alert">
          {error instanceof DocxRenderError && error.code === "too-large"
            ? t("docxTooLarge")
            : error.message}
        </p>
      )}
      {/* Focusable so keyboard users can scroll the pages (axe scrollable-region-focusable). */}
      <div
        ref={scrollerRef}
        className="ndv-docx-scroller"
        tabIndex={0}
        onScroll={updateCurrentPage}
      >
        <div className="ndv-docx-zoom" style={{ zoom }}>
          <div ref={containerRef} className={containerClassName} />
        </div>
      </div>
      {pages && <StatusBar pageCount={pages.length} />}
    </div>
  );
}
