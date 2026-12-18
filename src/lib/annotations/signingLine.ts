import { MAX_SIGNING_LINE } from "../xfdf/ndvData";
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

/** Parts of a signing line in the format of {@link buildSigningLine}; each is null when absent. */
export interface SigningLineParts {
  /** Signer's display name. */
  name: string | null;
  /** Signer's host user id. */
  userId: string | null;
  /** Signing time in UTC, ISO 8601 at minute precision; null unless a real date and time. */
  time: string | null;
}

const NO_PARTS: SigningLineParts = { name: null, userId: null, time: null };
const PREFIX = "Signed with ";
/** Fixed-length time part; anchored and without nested repetition, so it runs in linear time. */
const TIME = /^ (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC$/;

/** `YYYY-MM-DDTHH:MM:00.000Z` when the date and time exist, else null. */
function realTime(date: string, clock: string): string | null {
  const iso = `${date}T${clock}:00.000Z`;
  const parsed = new Date(iso);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === iso ? iso : null;
}

/**
 * Reads the parts of a signing line written by {@link buildSigningLine}. Parses by splitting on
 * the separators, without a regex that can backtrack. A line longer than 300 characters, with
 * other than two ` | ` separators, or with extra `[` or `]` gives all parts null; an impossible
 * date or time gives `time` null.
 *
 * @param line - The stored signing line.
 * @returns Name, user id and time, or nulls.
 */
export function parseSigningLine(line: string): SigningLineParts {
  if (line.length > MAX_SIGNING_LINE) return NO_PARTS;
  const parts = line.split("|");
  if (parts.length !== 3) return NO_PARTS;
  const [head, middle, tail] = parts;
  if (!head.startsWith(PREFIX) || !head.endsWith(" ")) return NO_PARTS;
  const label = head.slice(PREFIX.length, -1);
  if (!label.trim() || label.includes("[") || label.includes("]")) return NO_PARTS;
  // middle is " <name> [<userId>] "; the name and the id hold no brackets.
  if (middle.length < 4 || !middle.startsWith(" ") || !middle.endsWith("] ")) return NO_PARTS;
  const signer = middle.slice(1, -2);
  const open = signer.indexOf("[");
  if (open < 0 || open !== signer.lastIndexOf("[") || signer.includes("]")) return NO_PARTS;
  if (open > 0 && signer[open - 1] !== " ") return NO_PARTS;
  const name = open > 0 ? signer.slice(0, open - 1) : "";
  const userId = signer.slice(open + 1);
  const clock = TIME.exec(tail);
  if (!clock) return NO_PARTS;
  return { name, userId, time: realTime(clock[1], clock[2]) };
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
