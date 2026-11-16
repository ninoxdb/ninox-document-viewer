import type { HexColor } from "./model/types";

/** A built-in stamp. Labels are translated at render time. */
export interface PresetStamp {
  key: string;
  color: HexColor;
}

/** Built-in stamps, modelled on the standard business stamps of common PDF tools. */
export const PRESET_STAMPS: readonly PresetStamp[] = [
  { key: "approved", color: "#15803D" },
  { key: "rejected", color: "#B91C1C" },
  { key: "draft", color: "#1D4ED8" },
  { key: "final", color: "#15803D" },
  { key: "confidential", color: "#B91C1C" },
  { key: "reviewed", color: "#1D4ED8" },
  { key: "received", color: "#7C3AED" },
  { key: "paid", color: "#15803D" },
  { key: "forComment", color: "#C2410C" },
  { key: "copy", color: "#475569" },
];

/**
 * Builds the second stamp line with author and date.
 *
 * @param author - Name of the person stamping; may be empty.
 * @param date - Moment of stamping.
 * @param locale - BCP 47 locale for the date format.
 * @returns e.g. `"A. User, 22.10.2026 14:05"`.
 */
export function stampSubLabel(author: string, date: Date, locale: string): string {
  const when = date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  return author.trim() === "" ? when : `${author.trim()}, ${when}`;
}

/**
 * Size of a text stamp in PDF units, based on its label length.
 *
 * @param label - Main text.
 * @param hasSubLabel - Whether a second line is shown.
 * @returns Width and height.
 */
export function textStampSize(
  label: string,
  hasSubLabel: boolean,
): { width: number; height: number } {
  return { width: Math.max(90, label.length * 13 + 30), height: hasSubLabel ? 44 : 32 };
}
