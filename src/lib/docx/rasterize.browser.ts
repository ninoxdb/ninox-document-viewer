// Browser-only: DOM measurement, SVG image loading and canvas encoding. Covered by the
// Playwright export tests, not by unit coverage.
import { cloneWithCanvasImages } from "../dom/cloneWithCanvasImages.browser";
import { DocxExportError, toDocxExportError } from "./errors";
import {
  PX_PER_PT,
  findSafeBreaks,
  fitRasterScale,
  parsePageSize,
  planPageSlices,
  type PageSlice,
  type VerticalBox,
} from "./pageGeometry";
import { DEFAULT_DOCX_CLASS_PREFIX, DOCX_STYLE_ATTRIBUTE } from "./renderDocx";
import {
  buildForeignObjectSvg,
  bytesToDataUrl,
  inlineCssUrls,
  parseFontFamilies,
  svgToDataUrl,
} from "./snapshot";
import type { PageRasterizer, PdfPageImage, RasterizeOptions } from "./types";

/** Inherited properties copied from the page's parent so the snapshot lays out identically. */
const INHERITED_PROPERTIES = [
  "color",
  "direction",
  "font-family",
  "font-feature-settings",
  "font-kerning",
  "font-size",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-weight",
  "hyphens",
  "letter-spacing",
  "line-height",
  "text-align",
  "text-rendering",
  "text-transform",
  "white-space",
  "word-spacing",
  "-webkit-font-smoothing",
];

type StyleRoot = Document | ShadowRoot;

function styleRootOf(page: HTMLElement): StyleRoot {
  const root = page.getRootNode();
  return root instanceof ShadowRoot ? root : page.ownerDocument;
}

function classPrefixOf(page: HTMLElement): string {
  return page.classList[0] ?? DEFAULT_DOCX_CLASS_PREFIX;
}

/** Same-origin http(s) and blob: URLs may be fetched; documents must not make the export call out. */
function isFetchable(url: string): boolean {
  try {
    const { protocol, origin } = new URL(url, location.href);
    return ["http:", "https:", "blob:"].includes(protocol) && origin === location.origin;
  } catch {
    return false;
  }
}

/**
 * Fetches a URL into a data URL. `data:` URLs pass through; other origins are refused without a
 * request (empty result). A failed same-origin fetch keeps the URL so one bad resource is not fatal.
 */
export function createResourceInliner(): (url: string) => Promise<string> {
  const cache = new Map<string, Promise<string>>();
  return (url) => {
    if (url.startsWith("data:")) return Promise.resolve(url);
    if (!isFetchable(url)) return Promise.resolve("");
    let pending = cache.get(url);
    if (!pending) {
      pending = fetch(url)
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          return bytesToDataUrl(new Uint8Array(await blob.arrayBuffer()), blob.type);
        })
        .catch((error: unknown) => {
          console.warn(
            `NinoxDocumentViewer: could not inline ${url.slice(0, 80)} for PDF export`,
            error,
          );
          return url;
        });
      cache.set(url, pending);
    }
    return pending;
  };
}

function docxStyleText(root: StyleRoot, prefix: string): string {
  const tagged = root.querySelectorAll(`style[${DOCX_STYLE_ATTRIBUTE}="${prefix}"]`);
  // Pages rendered without renderDocx carry no tag; fall back to styles naming the prefix.
  const styles =
    tagged.length > 0
      ? Array.from(tagged)
      : Array.from(root.querySelectorAll("style")).filter((s) =>
          s.textContent?.includes(`.${prefix}`),
        );
  return styles.map((style) => style.textContent ?? "").join("\n");
}

function* walkRules(rules: CSSRuleList): Generator<CSSRule> {
  for (const rule of rules) {
    yield rule;
    if (rule instanceof CSSGroupingRule) yield* walkRules(rule.cssRules);
  }
}

function readableRules(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules;
  } catch (error) {
    // Cross-origin stylesheets are unreadable by design; their fonts cannot be inlined.
    if (error instanceof DOMException && error.name === "SecurityError") return null;
    throw error;
  }
}

function usedFontFamilies(page: HTMLElement): Set<string> {
  const values = new Set<string>([getComputedStyle(page).fontFamily]);
  for (const element of page.querySelectorAll("*")) {
    values.add(getComputedStyle(element).fontFamily);
  }
  return new Set([...values].flatMap(parseFontFamilies));
}

/** Host-page `@font-face` rules for fonts the page uses, with their files inlined. */
async function hostFontFaceCss(
  page: HTMLElement,
  inline: (url: string) => Promise<string>,
): Promise<string> {
  const families = usedFontFamilies(page);
  const parts: string[] = [];
  for (const sheet of page.ownerDocument.styleSheets) {
    const rules = readableRules(sheet);
    if (!rules) continue;
    const base = sheet.href ?? page.ownerDocument.baseURI;
    for (const rule of walkRules(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const [family] = parseFontFamilies(rule.style.getPropertyValue("font-family"));
      if (!family || !families.has(family)) continue;
      parts.push(await inlineCssUrls(rule.cssText, (url) => inline(new URL(url, base).href)));
    }
  }
  return parts.join("\n");
}

const XLINK_NS = "http://www.w3.org/1999/xlink";

async function cloneForSnapshot(
  page: HTMLElement,
  inline: (url: string) => Promise<string>,
): Promise<HTMLElement> {
  const clone = cloneWithCanvasImages(page);
  clone.style.margin = "0";
  clone.style.boxShadow = "none";
  const inlineUrl = (url: string) => inline(new URL(url, page.baseURI).href);
  for (const image of clone.querySelectorAll("img")) {
    const src = image.getAttribute("src");
    if (src && !src.startsWith("data:")) image.setAttribute("src", await inlineUrl(src));
    image.removeAttribute("loading");
  }
  // Slides reference pictures from SVG <image> elements and inline background images.
  for (const image of clone.querySelectorAll("image")) {
    for (const [namespace, name] of [
      [null, "href"],
      [XLINK_NS, "href"],
    ] as const) {
      const href = image.getAttributeNS(namespace, name);
      if (href && !href.startsWith("data:") && !href.startsWith("#")) {
        image.setAttributeNS(namespace, name, await inlineUrl(href));
      }
    }
  }
  for (const element of [clone, ...clone.querySelectorAll("[style*='url(']")]) {
    const style = element.getAttribute("style");
    if (style) element.setAttribute("style", await inlineCssUrls(style, inlineUrl));
  }
  return clone;
}

function wrapperStyleFor(page: HTMLElement): string {
  const parent = page.parentElement;
  if (!parent) return "";
  const computed = getComputedStyle(parent);
  return INHERITED_PROPERTIES.map((name) => [name, computed.getPropertyValue(name)] as const)
    .filter(([, value]) => value !== "")
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

function measureBreakBoxes(page: HTMLElement, layoutHeight: number): VerticalBox[] {
  const pageRect = page.getBoundingClientRect();
  // Converts viewport coordinates back to layout pixels when the viewer zooms with a transform.
  const factor = pageRect.height > 0 ? layoutHeight / pageRect.height : 1;
  const boxes: VerticalBox[] = [];
  const add = (rect: DOMRect) => {
    boxes.push({
      top: (rect.top - pageRect.top) * factor,
      bottom: (rect.bottom - pageRect.top) * factor,
    });
  };
  const range = page.ownerDocument.createRange();
  for (const paragraph of page.querySelectorAll("p")) {
    range.selectNodeContents(paragraph);
    for (const rect of range.getClientRects()) add(rect);
  }
  for (const element of page.querySelectorAll("tr, img, svg")) {
    add(element.getBoundingClientRect());
  }
  range.detach();
  return boxes;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new DocxExportError("image-load-failed", "The page snapshot could not be loaded."));
    image.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new DocxExportError("canvas-failed", "The canvas could not be encoded.")),
      type,
      quality,
    );
  });
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function paint(context: Canvas2D | null, image: HTMLImageElement, width: number, height: number) {
  if (!context) throw new DocxExportError("canvas-failed", "No 2D canvas context available.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
}

/**
 * Prefers OffscreenCanvas: Chromium schedules `HTMLCanvasElement.toBlob` encoding in idle time
 * and, when the main thread has none, waits about a second per call before encoding anyway.
 * `convertToBlob` encodes immediately.
 */
async function encodeImage(
  image: HTMLImageElement,
  width: number,
  height: number,
  options: RasterizeOptions,
): Promise<Uint8Array> {
  const type = options.format === "png" ? "image/png" : "image/jpeg";
  if (typeof OffscreenCanvas !== "undefined") {
    const offscreen = new OffscreenCanvas(width, height);
    try {
      paint(offscreen.getContext("2d"), image, width, height);
      const blob = await offscreen.convertToBlob({ type, quality: options.quality });
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      // Safari keeps canvas backing stores alive until GC; shrink to release memory now.
      offscreen.width = 0;
      offscreen.height = 0;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    paint(canvas.getContext("2d"), image, width, height);
    const blob = await canvasToBlob(canvas, type, options.quality);
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

interface PageMeasurements {
  widthPx: number;
  heightPx: number;
  widthPt: number;
  heightPt: number;
  slices: PageSlice[];
}

function measurePage(page: HTMLElement): PageMeasurements {
  const computed = getComputedStyle(page);
  const widthPx = parseFloat(computed.width);
  const heightPx = parseFloat(computed.height);
  if (!(widthPx > 0) || !(heightPx > 0)) {
    throw new DocxExportError(
      "page-not-laid-out",
      "A page has no size; keep the rendered pages attached and visible while exporting.",
    );
  }
  const size = parsePageSize(page.style.width, page.style.minHeight) ?? {
    widthPt: widthPx / PX_PER_PT,
    heightPt: heightPx / PX_PER_PT,
  };
  const pageHeightPx = size.heightPt * PX_PER_PT;
  const overflows = heightPx > pageHeightPx + 1;
  const slices = planPageSlices({
    contentHeight: heightPx,
    pageHeight: pageHeightPx,
    marginTop: parseFloat(computed.paddingTop) || 0,
    marginBottom: parseFloat(computed.paddingBottom) || 0,
    breakCandidates: overflows ? findSafeBreaks(measureBreakBoxes(page, heightPx)) : [],
  });
  return { widthPx, heightPx, ...size, slices };
}

/**
 * Creates the default {@link PageRasterizer}: snapshots each page into an SVG `<foreignObject>`,
 * draws it onto a canvas and encodes it as JPEG or PNG.
 *
 * Styles generated by docx-preview are embedded in the snapshot; host-page `@font-face` fonts
 * used by the page are fetched and inlined (an SVG image cannot load external resources).
 * Caches are per instance, so use one rasterizer per export.
 *
 * @returns A rasterizer for {@link docxPagesToPdf}.
 */
export function createBrowserRasterizer(): PageRasterizer {
  const inline = createResourceInliner();
  const docxCss = new Map<string, Promise<string>>();

  return async (page: HTMLElement, options: RasterizeOptions): Promise<PdfPageImage[]> => {
    try {
      const measured = measurePage(page);
      const prefix = classPrefixOf(page);
      const root = styleRootOf(page);
      let css = docxCss.get(prefix);
      if (!css) {
        css = inlineCssUrls(docxStyleText(root, prefix), inline);
        docxCss.set(prefix, css);
      }
      const style = page.ownerDocument.createElement("style");
      style.textContent = `${await hostFontFaceCss(page, inline)}\n${await css}`;
      const serializer = new XMLSerializer();
      const innerXhtml =
        serializer.serializeToString(style) +
        serializer.serializeToString(await cloneForSnapshot(page, inline));
      const wrapper = page.parentElement;
      const wrapperClass = wrapper?.classList.contains(`${prefix}-wrapper`)
        ? `${prefix}-wrapper`
        : "";
      const tallest = Math.max(...measured.slices.map((slice) => slice.sourceHeight));
      const scale = fitRasterScale(measured.widthPx, Math.max(1, tallest), options.scale);

      const images: PdfPageImage[] = [];
      for (const slice of measured.slices) {
        const svg = buildForeignObjectSvg({
          innerXhtml,
          wrapperClass,
          wrapperStyle: wrapperStyleFor(page),
          widthPx: measured.widthPx,
          heightPx: slice.sourceHeight,
          scale,
          offsetTopPx: slice.sourceTop,
          lang: page.closest("[lang]")?.getAttribute("lang") ?? "",
        });
        const image = await loadImage(svgToDataUrl(svg));
        const width = Math.max(1, Math.round(measured.widthPx * scale));
        const height = Math.max(1, Math.round(slice.sourceHeight * scale));
        images.push({
          bytes: await encodeImage(image, width, height, options),
          format: options.format,
          pageWidthPt: measured.widthPt,
          pageHeightPt: measured.heightPt,
          imageTopPt: slice.targetTop / PX_PER_PT,
          imageHeightPt: slice.sourceHeight / PX_PER_PT,
        });
      }
      return images;
    } catch (cause) {
      throw toDocxExportError(cause);
    }
  };
}
