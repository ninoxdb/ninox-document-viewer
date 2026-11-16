import type { Locale } from "./i18n";

/**
 * File size for display.
 *
 * @param bytes - Size in bytes.
 * @returns E.g. "512 B", "2.0 KB", "1.5 MB".
 */
export const formatSize = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * Date and time in the UI language, with two-digit day, month and hour so a number next to it
 * (e.g. a version number) never reads as part of the date.
 *
 * @param at - Time in ms since the epoch.
 * @param locale - UI language.
 * @returns The formatted time, or "" when `at` is null or undefined.
 * @example formatWhen(Date.UTC(2026, 0, 4, 9), "en-US") // "01/04/2026, 10:00 AM" in Berlin
 */
export function formatWhen(at: number | null | undefined, locale: Locale): string {
  return at == null
    ? ""
    : new Date(at).toLocaleString(locale, {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
}
