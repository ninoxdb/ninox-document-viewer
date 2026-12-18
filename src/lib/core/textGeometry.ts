import { mergeLineBoxes, type Box } from "../textSelection";
import type { PageText } from "./pdfExtras";

/**
 * Quads of a range of a page's text, for text markup (highlight, underline, strike-out, squiggly)
 * and replace marks.
 *
 * Boxes follow the viewer's text layer, which a user's selection and the viewer's search boxes come
 * from: character positions and the height above and below the baseline as `readPageText` measured
 * them (`TextItemBox.offsets` and `extent`); without them, glyph widths or the character count
 * and 0.8 / 0.2 of the font height. Like the viewer, the boxes of one line are merged into one;
 * rotated text gives one quad per text item.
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
    const up = (item.extent?.above ?? 0.8) * h;
    const down = (item.extent?.below ?? 0.2) * h;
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
  return mergeLines(quads);
}

/** Merges the axis-aligned quads of one line into one, as the viewer merges its selection boxes. */
function mergeLines(quads: number[]): number[] {
  const boxes: Box[] = [];
  for (let i = 0; i < quads.length; i += 8) {
    const [x1, y1, x2, y2, x3, y3] = quads.slice(i, i + 6);
    // TL, TR, BL: upright text has a horizontal top edge and a vertical left edge.
    if (y1 !== y2 || x1 !== x3 || x2 <= x1 || y1 <= y3) return quads;
    boxes.push({ left: x1, right: x2, top: -y1, bottom: -y3 });
  }
  return mergeLineBoxes(boxes, 0).flatMap((b) => [
    b.left,
    -b.top,
    b.right,
    -b.top,
    b.left,
    -b.bottom,
    b.right,
    -b.bottom,
  ]);
}
