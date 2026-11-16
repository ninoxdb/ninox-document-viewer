import type { HexColor } from "../model/types";

/** RGB colour with components in 0..1, the form PDF operators and `/C` arrays use. */
export type Rgb = readonly [number, number, number];

const HEX = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/**
 * Converts a `#RRGGBB` colour to PDF RGB components.
 *
 * @param hex - Colour such as `#E44234`; the `#` is optional.
 * @returns Components in 0..1. Malformed input yields black so a bad colour never aborts an export.
 * @example
 * hexToRgb("#FF8000"); // [1, 0.502, 0]
 */
export function hexToRgb(hex: HexColor): Rgb {
  const match = HEX.exec(hex.trim());
  if (!match) return [0, 0, 0];
  return [
    round(parseInt(match[1], 16) / 255),
    round(parseInt(match[2], 16) / 255),
    round(parseInt(match[3], 16) / 255),
  ];
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
