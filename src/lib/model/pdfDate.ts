/**
 * PDF date strings (ISO 32000-1, 7.9.4): `D:YYYYMMDDHHmmSSOHH'mm'`. Every part
 * after the year is optional; `O` is `+`, `-` or `Z`. Real-world files also
 * omit the `D:` prefix or the trailing apostrophe, so the parser is lenient.
 */
const PDF_DATE_PATTERN =
  /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:([+\-Z])(?:(\d{2})'?(?:(\d{2})'?)?)?)?$/;

const pad = (value: number, length = 2): string => String(value).padStart(length, "0");

function toNumber(part: string | undefined, fallback: number): number {
  return part === undefined ? fallback : Number(part);
}

function isInRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}

/**
 * Parses a PDF date string into an ISO 8601 timestamp in UTC.
 *
 * Missing parts default to the start of the period (`D:2026` is 1 January 2026,
 * 00:00). A date without time zone is treated as UTC.
 *
 * @param value - PDF date such as `D:20261018173216+02'00'`.
 * @returns ISO string such as `2026-10-18T15:32:16.000Z`, or `null` when `value`
 *   is missing or not a valid PDF date.
 * @example
 * parsePdfDate("D:20261018173216+02'00'"); // "2026-10-18T15:32:16.000Z"
 */
export function parsePdfDate(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const match = PDF_DATE_PATTERN.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = toNumber(match[2], 1);
  const day = toNumber(match[3], 1);
  const hour = toNumber(match[4], 0);
  const minute = toNumber(match[5], 0);
  const second = toNumber(match[6], 0);
  const offsetHours = toNumber(match[8], 0);
  const offsetMinutes = toNumber(match[9], 0);
  const valid =
    isInRange(month, 1, 12) &&
    isInRange(day, 1, 31) &&
    isInRange(hour, 0, 23) &&
    isInRange(minute, 0, 59) &&
    isInRange(second, 0, 59) &&
    isInRange(offsetHours, 0, 23) &&
    isInRange(offsetMinutes, 0, 59);
  if (!valid) return null;
  const sign = match[7] === "-" ? -1 : 1;
  const offset = match[7] === "Z" ? 0 : sign * (offsetHours * 60 + offsetMinutes);
  const utc = Date.UTC(year, month - 1, day, hour, minute, second) - offset * 60_000;
  const date = new Date(utc);
  // Date.UTC silently rolls 31 February into March; reject such dates.
  if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) return null;
  return date.toISOString();
}

const ISO_OFFSET_PATTERN = /([+-])(\d{2}):?(\d{2})$/;

/**
 * Formats an ISO 8601 timestamp as PDF date string.
 *
 * The wall-clock time and offset of `iso` are kept, so
 * `2026-10-18T17:32:16+02:00` becomes `D:20261018173216+02'00'`. UTC
 * timestamps (`Z` suffix or no offset) are written with the `Z` designator.
 * Sub-second precision is dropped because PDF dates have none.
 *
 * @param iso - ISO 8601 timestamp.
 * @returns PDF date string, or `""` when `iso` is not a valid date.
 * @example
 * formatPdfDate("2026-10-18T15:32:16.000Z"); // "D:20261018153216Z"
 */
export function formatPdfDate(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const offsetMatch = ISO_OFFSET_PATTERN.exec(iso.trim());
  const offsetMinutes = offsetMatch
    ? (offsetMatch[1] === "-" ? -1 : 1) * (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]))
    : 0;
  const local = new Date(time + offsetMinutes * 60_000);
  const stamp =
    pad(local.getUTCFullYear(), 4) +
    pad(local.getUTCMonth() + 1) +
    pad(local.getUTCDate()) +
    pad(local.getUTCHours()) +
    pad(local.getUTCMinutes()) +
    pad(local.getUTCSeconds());
  if (!offsetMatch) return `D:${stamp}Z`;
  const absolute = Math.abs(offsetMinutes);
  const sign = offsetMinutes < 0 ? "-" : "+";
  return `D:${stamp}${sign}${pad(Math.floor(absolute / 60))}'${pad(absolute % 60)}'`;
}
