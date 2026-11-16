/** CSS pixels per PDF point (CSS fixes 1in = 96px = 72pt). */
export const PX_PER_PT = 96 / 72;

const POINTS_PER_UNIT: Record<string, number> = {
  pt: 1,
  px: 72 / 96,
  in: 72,
  cm: 72 / 2.54,
  mm: 72 / 25.4,
  q: 72 / 101.6,
  pc: 12,
};

const LENGTH_PATTERN = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(pt|px|in|cm|mm|q|pc)$/;

/** ISO A4 in points, used when a section does not declare its page size. */
export const A4_PAGE_SIZE: PageSizePt = { widthPt: 595.28, heightPt: 841.89 };

/** A page size in PDF points. */
export interface PageSizePt {
  widthPt: number;
  heightPt: number;
}

/**
 * Converts an absolute CSS length to points.
 *
 * @param value - A CSS length such as `"595.30pt"`, `"21cm"` or `"0"`.
 * @returns The length in points, or `null` for empty, relative (`%`, `em`) or invalid values.
 * @example
 * ```ts
 * cssLengthToPoints("1in"); // 72
 * ```
 */
export function cssLengthToPoints(value: string | null | undefined): number | null {
  const text = value?.trim().toLowerCase() ?? "";
  if (text === "0") return 0;
  const match = LENGTH_PATTERN.exec(text);
  if (!match) return null;
  return Number(match[1]) * POINTS_PER_UNIT[match[2]];
}

/**
 * Reads a page size from the inline `width` / `min-height` that docx-preview writes on each
 * rendered `<section>`.
 *
 * @param width - The section's `style.width`.
 * @param minHeight - The section's `style.minHeight`.
 * @returns The page size, or `null` if either value is missing or not a positive length.
 */
export function parsePageSize(width: string, minHeight: string): PageSizePt | null {
  const widthPt = cssLengthToPoints(width);
  const heightPt = cssLengthToPoints(minHeight);
  if (!widthPt || !heightPt || widthPt < 0 || heightPt < 0) return null;
  return { widthPt, heightPt };
}

/** Browser canvas limits; the defaults are the tightest common ones (iOS Safari). */
export interface CanvasLimits {
  /** Maximum width × height in device pixels. */
  maxPixels: number;
  /** Maximum width or height in device pixels. */
  maxDimension: number;
}

/** Canvas limits that hold on iOS Safari, desktop Safari, Chrome and Firefox. */
export const SAFE_CANVAS_LIMITS: CanvasLimits = { maxPixels: 16_777_216, maxDimension: 16_384 };

/**
 * Picks the largest raster scale not exceeding `requestedScale` that keeps the canvas within
 * the browser limits.
 *
 * @param widthPx - Canvas width at scale 1, in CSS pixels.
 * @param heightPx - Canvas height at scale 1, in CSS pixels.
 * @param requestedScale - Device pixels per CSS pixel (2 ≈ 192 dpi).
 * @param limits - Canvas limits to respect.
 * @returns The scale to use.
 * @throws {RangeError} If a size or the requested scale is not a positive finite number.
 */
export function fitRasterScale(
  widthPx: number,
  heightPx: number,
  requestedScale: number,
  limits: CanvasLimits = SAFE_CANVAS_LIMITS,
): number {
  for (const [name, value] of Object.entries({ widthPx, heightPx, requestedScale })) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`${name} must be a positive number, got ${value}`);
    }
  }
  return Math.min(
    requestedScale,
    Math.sqrt(limits.maxPixels / (widthPx * heightPx)),
    limits.maxDimension / widthPx,
    limits.maxDimension / heightPx,
  );
}

/** Input for {@link planPageSlices}. All lengths share one unit (CSS pixels in practice). */
export interface SliceInput {
  /** Rendered height of the section. */
  contentHeight: number;
  /** Nominal page height from the document. */
  pageHeight: number;
  /** Top page margin, re-applied on continuation sheets. */
  marginTop: number;
  /** Bottom page margin, kept blank on every sheet but the last. */
  marginBottom: number;
  /** Y positions (from the section top) where a cut does not split a line, e.g. paragraph ends. */
  breakCandidates: readonly number[];
}

/** One output sheet: a horizontal band of the rendered section and where it goes on the sheet. */
export interface PageSlice {
  /** Top of the band within the rendered section. */
  sourceTop: number;
  /** Height of the band. */
  sourceHeight: number;
  /** Distance from the sheet's top edge at which the band is drawn. */
  targetTop: number;
}

/** Rounding slack so a section a fraction of a pixel taller than its page is not split. */
const SLICE_TOLERANCE = 1;
/** A cut must leave at least this share of the usable area filled, otherwise cut hard. */
const MIN_FILL = 0.5;

/**
 * Splits a rendered section that is taller than its page into page-sized bands.
 *
 * docx-preview only breaks pages at explicit breaks, so a long section renders as one tall
 * element. This chooses cuts at the latest break candidate that fits, falling back to a hard
 * cut when none does.
 *
 * @param input - Section and page measurements.
 * @returns At least one slice; exactly one when the content fits on the page.
 * @throws {RangeError} If `pageHeight` is not positive.
 * @example
 * ```ts
 * planPageSlices({ contentHeight: 1500, pageHeight: 1000, marginTop: 100, marginBottom: 100,
 *   breakCandidates: [850] });
 * // [{ sourceTop: 0, sourceHeight: 850, targetTop: 0 },
 * //  { sourceTop: 850, sourceHeight: 650, targetTop: 100 }]
 * ```
 */
export function planPageSlices(input: SliceInput): PageSlice[] {
  const { contentHeight, pageHeight } = input;
  if (!(pageHeight > 0)) throw new RangeError(`pageHeight must be positive, got ${pageHeight}`);
  const marginsFit = input.marginTop + input.marginBottom < pageHeight;
  const marginTop = marginsFit ? Math.max(0, input.marginTop) : 0;
  const marginBottom = marginsFit ? Math.max(0, input.marginBottom) : 0;
  const candidates = [...input.breakCandidates].sort((a, b) => a - b);

  const slices: PageSlice[] = [];
  let start = 0;
  for (;;) {
    const targetTop = slices.length === 0 ? 0 : marginTop;
    const room = pageHeight - targetTop;
    if (contentHeight - start <= room + SLICE_TOLERANCE) {
      slices.push({
        sourceTop: start,
        sourceHeight: Math.max(0, contentHeight - start),
        targetTop,
      });
      return slices;
    }
    const usable = room - marginBottom;
    const maxEnd = start + usable;
    const minEnd = start + usable * MIN_FILL;
    const fitting = candidates.filter((c) => c > minEnd && c <= maxEnd);
    const end = fitting.length > 0 ? fitting[fitting.length - 1] : maxEnd;
    slices.push({ sourceTop: start, sourceHeight: end - start, targetTop });
    start = end;
  }
}

/** Vertical extent of a rendered box (line fragment, table row, image). */
export interface VerticalBox {
  top: number;
  bottom: number;
}

/**
 * Finds y positions where a page can be cut without slicing through any box: the bottom edges
 * of boxes that no other box straddles.
 *
 * @param boxes - Line fragments, table rows and images, relative to the section top.
 * @returns Sorted, de-duplicated cut positions.
 */
export function findSafeBreaks(boxes: readonly VerticalBox[]): number[] {
  const sorted = boxes
    .filter((box) => box.bottom > box.top)
    .sort((a, b) => a.top - b.top || a.bottom - b.bottom);
  const breaks: number[] = [];
  // Sweep top-down: a bottom edge is safe when no box starting above it ends below it.
  const bottoms = [...new Set(sorted.map((box) => box.bottom))].sort((a, b) => a - b);
  let index = 0;
  let reach = -Infinity;
  for (const y of bottoms) {
    while (index < sorted.length && sorted[index].top < y) {
      reach = Math.max(reach, sorted[index].bottom);
      index++;
    }
    if (reach <= y) breaks.push(y);
  }
  return breaks;
}
