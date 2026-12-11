// Browser-only: the renderer lays out slides in the DOM and draws charts on canvas. Covered by the
// Playwright PPTX tests, not by unit coverage.
import type { SlideHandle } from "@aiden0z/pptx-renderer";
import { neutralizeLinks } from "../dom/neutralizeLinks";
import { assertPptx } from "./detect";
import { toPptxRenderError } from "./errors";
import { slideSizePt } from "./slideSize";

/** Class on each slide's `<section>`; also the snapshot class prefix during PDF export. */
export const PPTX_SLIDE_CLASS = "ndv-pptx-slide";

/** One rendered slide. */
export interface PptxSlide {
  /** The `<section>` holding the slide, sized exactly to the slide. */
  element: HTMLElement;
  /** Slide width in points. */
  widthPt: number;
  /** Slide height in points. */
  heightPt: number;
}

/** Result of {@link renderPptx}. */
export interface PptxRenderResult {
  /** Rendered slides in presentation order. */
  pages: PptxSlide[];
  /** Releases charts and object URLs. Call before discarding the rendered slides. */
  dispose(): void;
}

function toArrayBuffer(bytes: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) return bytes;
  return bytes.slice().buffer;
}

/**
 * Renders a PPTX file into `container` as HTML/SVG, one `<section>` per slide, entirely in the
 * browser.
 *
 * The container's previous content is replaced. Keep the container attached to the document,
 * because the slides must be laid out for PDF export. External media (images or video linked by
 * URL instead of embedded) is not loaded, so opening a file never contacts other servers.
 *
 * @param bytes - The PPTX file contents.
 * @param container - Element to render into.
 * @returns The rendered slides with their sizes, and a `dispose` function.
 * @throws {PptxRenderError} `encrypted-or-legacy`, `not-pptx` or `corrupt`.
 * @example
 * ```ts
 * const { pages, dispose } = await renderPptx(await file.arrayBuffer(), viewerElement);
 * const pdf = await docxPagesToPdf(pages.map((p) => p.element), { scale: 2, title: file.name });
 * dispose();
 * ```
 */
export async function renderPptx(
  bytes: ArrayBuffer | Uint8Array,
  container: HTMLElement,
): Promise<PptxRenderResult> {
  assertPptx(bytes);
  const mediaUrlCache = new Map<string, string>();
  const handles: SlideHandle[] = [];
  const dispose = () => {
    for (const handle of handles.splice(0)) handle.dispose();
    // The cache is shared across slides, so the slides do not revoke its URLs themselves.
    for (const url of mediaUrlCache.values()) URL.revokeObjectURL(url);
    mediaUrlCache.clear();
  };

  try {
    // Loaded on demand: the renderer, ECharts and JSZip are only needed for presentations.
    const { buildPresentation, parseZip, renderSlide, RECOMMENDED_ZIP_LIMITS } =
      await import("@aiden0z/pptx-renderer");
    const presentation = buildPresentation(
      await parseZip(toArrayBuffer(bytes), RECOMMENDED_ZIP_LIMITS),
    );
    const size = slideSizePt(presentation.width, presentation.height);
    container.replaceChildren();
    const pages: PptxSlide[] = [];
    for (const slide of presentation.slides) {
      const handle = renderSlide(presentation, slide, {
        externalMedia: "block",
        // EMF previews with embedded PDFs would need a second pdf.js copy; they are skipped.
        pdfjs: false,
        mediaUrlCache,
        onNodeError: (nodeId, error) =>
          console.warn(
            `NinoxDocumentViewer: slide ${slide.index + 1}, shape ${nodeId} failed`,
            error,
          ),
      });
      handles.push(handle);
      const section = container.ownerDocument.createElement("section");
      section.className = PPTX_SLIDE_CLASS;
      // Point sizes let the PDF rasteriser read the paper size from the inline style.
      section.style.width = `${size.widthPt}pt`;
      section.style.minHeight = `${size.heightPt}pt`;
      section.style.height = `${size.heightPt}pt`;
      section.append(handle.element);
      container.append(section);
      pages.push({ element: section, ...size });
    }
    await Promise.all(handles.map((handle) => handle.ready));
    neutralizeLinks(container);
    // Web fonts used by the slides only start loading once layout runs.
    container.getBoundingClientRect();
    await container.ownerDocument.fonts?.ready;
    return { pages, dispose };
  } catch (cause) {
    dispose();
    throw toPptxRenderError(cause);
  }
}
