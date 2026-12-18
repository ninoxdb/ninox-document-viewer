import type { Locale } from "./i18n/locales";
import { CATALOGS, type MessageKey } from "./i18n/translate";
import type { HexColor } from "./model/types";

/** Colour the stamp dialog starts with for a new custom stamp. */
export const CUSTOM_STAMP_COLOR: HexColor = "#1D4ED8";

/** The stamp dialog's "Include date" starts on: new text stamps carry the author and date line. */
export const STAMP_INCLUDES_DATE = true;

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
 * The built-in stamp a label names, in any UI language, with that language.
 *
 * @param label - Stamp label, e.g. `GENEHMIGT` or `APPROVED`.
 * @returns The preset and the first locale whose label it is, or undefined.
 */
export function presetStampFor(label: string): { preset: PresetStamp; locale: Locale } | undefined {
  for (const [locale, messages] of Object.entries(CATALOGS) as [
    Locale,
    (typeof CATALOGS)[Locale],
  ][]) {
    for (const preset of PRESET_STAMPS)
      if (messages[`stamp_${preset.key}` as MessageKey] === label) return { preset, locale };
  }
  return undefined;
}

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
 * Size of a text stamp in PDF units, wide enough for the label and the second line.
 *
 * @param label - Main text.
 * @param subLabel - Second line (author and date), if shown.
 * @returns Width and height.
 */
export function textStampSize(label: string, subLabel?: string): { width: number; height: number } {
  // About 4.6 pt per character of the 8.8 pt second line (0.2 × the 44 pt height).
  const subWidth = subLabel ? subLabel.length * 4.6 + 24 : 0;
  return {
    width: Math.max(90, label.length * 13 + 30, subWidth),
    height: subLabel ? 44 : 32,
  };
}
