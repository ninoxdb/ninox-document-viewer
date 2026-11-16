import { PX_PER_PT, type PageSizePt } from "../docx/pageGeometry";
import { PptxRenderError } from "./errors";

/**
 * Converts the slide size the renderer reports (CSS pixels) to PDF points.
 *
 * @param widthPx - Slide width in CSS pixels.
 * @param heightPx - Slide height in CSS pixels.
 * @returns The slide size in points, e.g. 960 × 540 for a 16:9 slide.
 * @throws {PptxRenderError} `corrupt` if either dimension is not a positive finite number.
 */
export function slideSizePt(widthPx: number, heightPx: number): PageSizePt {
  const valid = (value: number) => Number.isFinite(value) && value > 0;
  if (!valid(widthPx) || !valid(heightPx)) {
    throw new PptxRenderError("corrupt", `Invalid slide size ${widthPx} × ${heightPx}.`);
  }
  return { widthPt: widthPx / PX_PER_PT, heightPt: heightPx / PX_PER_PT };
}
