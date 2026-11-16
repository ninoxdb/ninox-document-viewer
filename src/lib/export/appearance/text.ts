import type { PDFRef } from "@cantoo/pdf-lib";
import type { Rgb } from "../color";
import { pdfNumber, type ContentBuilder } from "../content";
import { SYNTHETIC_ITALIC_SHEAR, type EmbeddedFont } from "../fontRegistry";

/** Line height as a multiple of the font size, close to CSS `line-height: 1.2`. */
export const LINE_HEIGHT = 1.2;

/**
 * Splits text into lines that fit a width. Explicit line breaks are kept; words longer than a
 * line are broken between characters.
 *
 * @param text - Text with `\n` line breaks; tabs count as spaces.
 * @param maxWidth - Available width.
 * @param measure - Width of a string at the drawing size.
 * @returns The lines, at least one (possibly empty).
 * @example
 * wrapText("aa bb", 15, (s) => s.length * 5); // ["aa", "bb"]
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").replace(/\t/g, " ").split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(?<= )/)) {
      const candidate = line + word;
      if (line === "" || measure(candidate.trimEnd()) <= maxWidth) {
        line = candidate;
        if (measure(line.trimEnd()) > maxWidth) line = breakWord(line, maxWidth, measure, lines);
        continue;
      }
      lines.push(line.trimEnd());
      line = measure(word.trimEnd()) > maxWidth ? breakWord(word, maxWidth, measure, lines) : word;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** Pushes full-width chunks of `word` to `lines` and returns the remainder. */
function breakWord(
  word: string,
  maxWidth: number,
  measure: (s: string) => number,
  lines: string[],
): string {
  let rest = "";
  for (const ch of word) {
    if (rest !== "" && measure((rest + ch).trimEnd()) > maxWidth) {
      lines.push(rest);
      rest = "";
    }
    rest += ch;
  }
  return rest;
}

/**
 * Vertical metrics of a font at a size.
 *
 * @param font - Embedded font.
 * @param size - Font size.
 * @returns Ascent (above baseline) and full height (ascent + descent).
 */
export function fontMetrics(font: EmbeddedFont, size: number): { ascent: number; height: number } {
  return {
    ascent: font.font.heightAtSize(size, { descender: false }),
    height: font.font.heightAtSize(size),
  };
}

/** Splits text into runs of the first face (the font, then its fallbacks) that has each glyph. */
function runs(
  font: EmbeddedFont,
  text: string,
): { face: EmbeddedFont; index: number; text: string }[] {
  const faces = [font, ...(font.fallbacks ?? [])];
  const result: { face: EmbeddedFont; index: number; text: string }[] = [];
  for (const ch of text) {
    const index = Math.max(
      0,
      faces.findIndex((f) => f.codePoints.has(ch.codePointAt(0) as number)),
    );
    const last = result.at(-1);
    if (last?.index === index) last.text += ch;
    else result.push({ face: faces[index], index, text: ch });
  }
  return result;
}

/** Resource name of a font's face: the name itself, then `<name>_1`, … for its fallbacks. */
const faceName = (name: string, index: number) => (index === 0 ? name : `${name}_${index}`);

/**
 * Width of text drawn with a font and its fallbacks.
 *
 * @param font - Embedded font.
 * @param text - Text already sanitized for the font.
 * @param size - Font size.
 * @returns Width in points.
 */
export function textWidth(font: EmbeddedFont, text: string, size: number): number {
  return runs(font, text).reduce(
    (sum, run) => sum + run.face.font.widthOfTextAtSize(run.text, size),
    0,
  );
}

/**
 * Font resources for an appearance stream: the font and each of its fallbacks.
 *
 * @param name - Resource name of the font, without slash.
 * @param font - Embedded font.
 * @returns Resource names mapped to font references, as `drawTextLine` uses them.
 */
export function fontResources(name: string, font: EmbeddedFont): Record<string, PDFRef> {
  return Object.fromEntries(
    [font, ...(font.fallbacks ?? [])].map((face, i) => [faceName(name, i), face.font.ref]),
  );
}

/**
 * Writes one line of text.
 *
 * @param content - Target builder.
 * @param font - Embedded font; synthetic italics are slanted here. Fallback faces are switched to
 *   per run, named as in `fontResources`.
 * @param resourceName - Font resource name without slash.
 * @param size - Font size.
 * @param color - Text colour.
 * @param x - Baseline start x.
 * @param y - Baseline y.
 * @param text - Text already sanitized for the font.
 */
export function drawTextLine(
  content: ContentBuilder,
  font: EmbeddedFont,
  resourceName: string,
  size: number,
  color: Rgb,
  x: number,
  y: number,
  text: string,
): void {
  if (text === "") return;
  const shear = font.syntheticItalic ? SYNTHETIC_ITALIC_SHEAR : 0;
  const tf = (index: number) => `/${faceName(resourceName, index)} ${pdfNumber(size)} Tf`;
  const parts = runs(font, text);
  content
    .raw("BT")
    .raw(tf(parts[0].index))
    .fillColor(color)
    .raw(`1 0 ${pdfNumber(shear)} 1 ${pdfNumber(x)} ${pdfNumber(y)} Tm`);
  // Each Tj advances the text position, so the runs follow each other.
  parts.forEach((run, i) => {
    if (i > 0) content.raw(tf(run.index));
    content.raw(`${run.face.font.encodeText(run.text).toString()} Tj`);
  });
  content.raw("ET");
}
