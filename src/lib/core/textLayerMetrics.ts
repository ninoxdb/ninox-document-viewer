import type { TextLayerMetrics } from "./pdfExtras";

/** Size the fonts are measured at; large, so rounded metrics stay precise. */
const SIZE = 1000;

/**
 * Metrics of the system fonts behind the generic families, measured with `@napi-rs/canvas`, the
 * way pdf.js measures them for the viewer's text layer in the browser. The same system fonts give
 * the same boxes as the viewer on that machine.
 *
 * @returns The metrics, or undefined without `@napi-rs/canvas` (optional dependency).
 */
export async function nodeTextLayerMetrics(): Promise<TextLayerMetrics | undefined> {
  let canvas: typeof import("@napi-rs/canvas");
  try {
    canvas = await import("@napi-rs/canvas");
  } catch {
    return undefined;
  }
  const ctx = canvas.createCanvas(1, 1).getContext("2d");
  const fonts = new Map<string, { ascent: number; descent: number } | undefined>();
  const setFamily = (family: string) => {
    ctx.font = `${SIZE}px ${family}`;
  };
  return {
    font(family) {
      if (!fonts.has(family)) {
        setFamily(family);
        const metrics = ctx.measureText("");
        const ascent = metrics.fontBoundingBoxAscent / SIZE;
        const descent = Math.abs(metrics.fontBoundingBoxDescent) / SIZE;
        fonts.set(family, ascent > 0 ? { ascent, descent } : undefined);
      }
      return fonts.get(family);
    },
    width(family, text) {
      setFamily(family);
      ctx.fontKerning = "auto";
      return ctx.measureText(text).width;
    },
    laidOutWidth(family, text) {
      setFamily(family);
      ctx.fontKerning = "normal";
      return ctx.measureText(text).width;
    },
  };
}
