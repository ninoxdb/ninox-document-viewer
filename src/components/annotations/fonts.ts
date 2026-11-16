import type { FontStyle } from "../../lib/model/types";

/** CSS font stacks matching the PDF base fonts. */
export const FONT_STACKS: Record<FontStyle["family"], string> = {
  Helvetica: "Helvetica, Arial, 'Noto Sans', 'Liberation Sans', sans-serif",
  Times: "'Times New Roman', Times, 'Noto Serif', 'Liberation Serif', serif",
  Courier: "'Courier New', Courier, 'Noto Sans Mono', 'Liberation Mono', monospace",
};

let measureContext: CanvasRenderingContext2D | null | undefined;

/**
 * Measures text with canvas metrics; falls back to an average glyph width (tests, SSR).
 *
 * @param text - Text to measure.
 * @param font - Font style.
 * @returns Width in the font's size unit.
 */
export function measureText(text: string, font: FontStyle): number {
  if (measureContext === undefined) {
    measureContext =
      typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  }
  if (!measureContext) return text.length * font.size * 0.55;
  measureContext.font = cssFont(font);
  return measureContext.measureText(text).width;
}

/**
 * CSS `font` shorthand for a font style.
 *
 * @param font - Font style.
 * @returns e.g. `bold 12px Helvetica, …`.
 */
export function cssFont(font: FontStyle): string {
  return `${font.italic ? "italic " : ""}${font.bold ? "bold " : ""}${font.size}px ${FONT_STACKS[font.family]}`;
}
