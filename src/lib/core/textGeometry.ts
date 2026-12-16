import type { PageText } from "./pdfExtras";

/**
 * Quads of a range of a page's text, for text markup (highlight, underline, strike-out, squiggly)
 * and replace marks.
 *
 * Positions inside a text item come from the font's glyph widths when `readPageText` found them
 * (`TextItemBox.offsets`, as the viewer's text layer places characters); otherwise they are
 * interpolated by character count, which in proportional fonts can be a fraction of a character
 * off. Whole items are exact. One quad per text item the range touches.
 *
 * @param text - Page text from `readPageText`.
 * @param start - Start offset in `text.text` (inclusive).
 * @param end - End offset (exclusive).
 * @returns Quads in PDF user space, 8 numbers each (TL, TR, BL, BR); empty when the range covers
 *   no text item.
 */
export function quadsForRange(text: PageText, start: number, end: number): number[] {
  const quads: number[] = [];
  text.items.forEach((item, i) => {
    const from = text.itemStarts[i];
    const to = from + item.length;
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    if (b <= a || item.length === 0) return;
    const [m0, m1, , , e, f] = item.transform;
    const scale = Math.hypot(m0, m1) || 1;
    const dx = m0 / scale;
    const dy = m1 / scale;
    // Unit normal pointing up from the baseline.
    const nx = -dy;
    const ny = dx;
    const h = item.height || scale;
    const share = (offset: number) =>
      item.offsets ? item.offsets[offset - from] : (offset - from) / item.length;
    const x0 = e + dx * item.width * share(a);
    const y0 = f + dy * item.width * share(a);
    const x1 = e + dx * item.width * share(b);
    const y1 = f + dy * item.width * share(b);
    // Descenders reach about a fifth of the font size below the baseline.
    const up = 0.8 * h;
    const down = 0.2 * h;
    quads.push(
      x0 + nx * up,
      y0 + ny * up,
      x1 + nx * up,
      y1 + ny * up,
      x0 - nx * down,
      y0 - ny * down,
      x1 - nx * down,
      y1 - ny * down,
    );
  });
  return quads;
}
