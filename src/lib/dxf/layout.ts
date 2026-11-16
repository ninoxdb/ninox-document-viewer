/** Axis-aligned extents of a drawing, in drawing units. */
export interface DrawingBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** A PDF page with a drawing fitted into its printable area. */
export interface DrawingPage {
  widthPt: number;
  heightPt: number;
  /** Size of the page image in pixels. */
  pixelWidth: number;
  pixelHeight: number;
  /** Drawing point at the centre of the page. */
  centerX: number;
  centerY: number;
  /** Width of the drawing area the whole page shows, in drawing units. */
  viewWidth: number;
}

/** Options for {@link drawingPage}. */
export interface DrawingPageOptions {
  /** Resolution of the page image. */
  dpi: number;
  /** Largest image width or height the renderer supports, in pixels. */
  maxPixels: number;
}

/** ISO A3 in points (297 × 420 mm). */
const A3 = { short: 841.89, long: 1190.55 };
/** 10 mm. */
const MARGIN_PT = 28.35;

/**
 * Lays a drawing out on an A3 page: landscape for wide drawings, portrait for tall ones, scaled
 * to fit inside a 10 mm margin and centred.
 *
 * @param bounds - Extents of the visible drawing.
 * @param options - Image resolution and the renderer's size limit.
 * @returns Page size, image size and the view to render.
 * @example
 * const page = drawingPage({ minX: 0, maxX: 420, minY: 0, maxY: 297 }, { dpi: 200, maxPixels: 4096 });
 * // page.widthPt === 1190.55 (landscape), page.pixelWidth === 3307
 */
export function drawingPage(bounds: DrawingBounds, options: DrawingPageOptions): DrawingPage {
  // A drawing of one point or a straight line still needs an area to scale.
  const width = Math.max(bounds.maxX - bounds.minX, 0);
  const height = Math.max(bounds.maxY - bounds.minY, 0);
  const extent = Math.max(width, height) || 1;
  const drawingWidth = Math.max(width, extent * 1e-3);
  const drawingHeight = Math.max(height, extent * 1e-3);

  const landscape = drawingWidth >= drawingHeight;
  const widthPt = landscape ? A3.long : A3.short;
  const heightPt = landscape ? A3.short : A3.long;
  const scale = Math.min(
    (widthPt - 2 * MARGIN_PT) / drawingWidth,
    (heightPt - 2 * MARGIN_PT) / drawingHeight,
  );

  let pixelScale = options.dpi / 72;
  const largest = Math.max(widthPt, heightPt) * pixelScale;
  if (largest > options.maxPixels) pixelScale *= options.maxPixels / largest;

  return {
    widthPt,
    heightPt,
    pixelWidth: Math.max(1, Math.floor(widthPt * pixelScale)),
    pixelHeight: Math.max(1, Math.floor(heightPt * pixelScale)),
    centerX: (bounds.minX + bounds.maxX) / 2,
    centerY: (bounds.minY + bounds.maxY) / 2,
    viewWidth: widthPt / scale,
  };
}

/**
 * Formats a layer colour for CSS.
 *
 * @param color - RGB value as dxf-viewer reports it, e.g. `0xff0000`.
 * @returns `#rrggbb`.
 */
export function cssColor(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}
