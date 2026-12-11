import { wrapText } from "./paths";

/** Longest user name on a signing line (spec sign-record SL3). */
const MAX_NAME = 60;
/** Product name on a signing line when the host passes none. */
const DEFAULT_LABEL = "NinoxDocumentViewer";
/** Line height as a multiple of the font size. */
const LEADING = 1.2;

/**
 * The signing line of a signature (SL3), from the device clock in UTC. "Signed with <label>" is not
 * translated (A2).
 *
 * @param userName - Display name, cut to 60 characters.
 * @param userId - Host user id.
 * @param now - Signing time.
 * @param label - Product name after "Signed with", default `NinoxDocumentViewer`; separators and control characters are removed.
 * @returns e.g. `Signed with NinoxDocumentViewer | Anna Berg [u-anna] | 2026-03-04 05:06 UTC`.
 */
export function buildSigningLine(
  userName: string,
  userId: string,
  now: Date,
  label = DEFAULT_LABEL,
): string {
  const time = now.toISOString().slice(0, 16).replace("T", " ");
  // The name cannot fake the separators, the id brackets or line breaks (security pass S2).
  const clean = (text: string) =>
    text
      .replace(/[|[\]\p{C}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  const name = clean(userName).slice(0, MAX_NAME);
  const product = clean(label).slice(0, MAX_NAME) || DEFAULT_LABEL;
  return `Signed with ${product} | ${name} [${userId}] | ${time} UTC`;
}

/** How a signing line is drawn at the bottom of its stamp box. */
export interface SigningLineLayout {
  /** Font size in points. */
  size: number;
  /** One or two lines, top to bottom. */
  lines: string[];
  /** Height the lines take at the bottom of the box. */
  height: number;
}

const SEP = " | ";

/** Drops a trailing ` [userId]` (the id contains no `]`). */
function stripUserId(middle: string): string {
  if (!middle.endsWith("]")) return middle;
  const open = middle.indexOf("[", middle.lastIndexOf("]", middle.length - 2) + 1);
  if (open < 0) return middle;
  return middle.slice(0, open > 0 && middle[open - 1] === " " ? open - 1 : open);
}

/** Shorter forms of a line, cut at part boundaries: without `[userId]`, then without the name, then the prefix only. */
function cuts(text: string): string[] {
  // Split at the first and the last " | " without a backtracking regex.
  const first = text.indexOf(SEP);
  const last = text.lastIndexOf(SEP);
  if (first < 0 || last < first + SEP.length) return [];
  const prefix = text.slice(0, first);
  const middle = text.slice(first + SEP.length, last);
  const time = text.slice(last + SEP.length);
  const name = stripUserId(middle);
  return [name && `${prefix} | ${name} | ${time}`, `${prefix} | ${time}`, prefix].filter(Boolean);
}

/**
 * Lays out a signing line (SL4), the same way on screen and in the PDF: 5 pt when it fits, else
 * 4 pt, else wrapped at 4 pt to at most 2 lines; text that still does not fit is cut at a part
 * boundary, starting with `[userId]`.
 *
 * @param text - The signing line.
 * @param maxWidth - Width of the stamp box.
 * @param measure - Width of a string at a font size, in the unit of `maxWidth`.
 * @returns Size, lines and height.
 */
export function layoutSigningLine(
  text: string,
  maxWidth: number,
  measure: (text: string, size: number) => number,
): SigningLineLayout {
  const layout = (lines: string[], size: number) => ({
    size,
    lines,
    height: lines.length * size * LEADING,
  });
  for (const size of [5, 4]) if (measure(text, size) <= maxWidth) return layout([text], size);
  let lines = wrapText(text, maxWidth, (s) => measure(s, 4));
  for (const shorter of cuts(text)) {
    if (lines.length <= 2) break;
    lines = wrapText(shorter, maxWidth, (s) => measure(s, 4));
  }
  return layout(lines.slice(0, 2), 4);
}
