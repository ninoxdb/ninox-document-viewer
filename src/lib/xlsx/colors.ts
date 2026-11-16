import { childNamed, childrenNamed, numberAttribute, parseXmlPart } from "./xml";

/** The legacy 64-colour palette `indexed` colours refer to, unless the workbook overrides it. */
export const DEFAULT_INDEXED_COLORS: readonly string[] = [
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "800000", "008000", "000080", "808000", "800080", "008080", "C0C0C0", "808080",
  "9999FF", "993366", "FFFFCC", "CCFFFF", "660066", "FF8080", "0066CC", "CCCCFF",
  "000080", "FF00FF", "FFFF00", "00FFFF", "800080", "800000", "008080", "0000FF",
  "00CCFF", "CCFFFF", "CCFFCC", "FFFF99", "99CCFF", "FF99CC", "CC99FF", "FFCC99",
  "3366FF", "33CCCC", "99CC00", "FFCC00", "FF9900", "FF6600", "666699", "969696",
  "003366", "339966", "003300", "333300", "993300", "993366", "333399", "333333",
]; // prettier-ignore

/**
 * Office theme colours in the order SpreadsheetML theme indexes use: lt1, dk1, lt2, dk2,
 * accent1–6, hlink, folHlink. Used when a workbook has no theme part.
 */
export const DEFAULT_THEME_COLORS: readonly string[] = [
  "FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31",
  "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72",
]; // prettier-ignore

/** Colours a style can refer to: theme colours and the indexed palette. */
export interface ColorContext {
  themeColors: readonly string[];
  indexedColors: readonly string[];
}

const HEX = /^(?:[0-9A-Fa-f]{2})?([0-9A-Fa-f]{6})$/;
// System foreground and background in the indexed palette.
const INDEXED_SYSTEM: Record<number, string> = { 64: "000000", 65: "FFFFFF" };
const SCHEME_ORDER = ["lt1", "dk1", "lt2", "dk2"];
const ACCENTS = ["accent1", "accent2", "accent3", "accent4", "accent5", "accent6"];

function rgbToHsl([r, g, b]: number[]): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hueToRgb(p: number, q: number, t: number): number {
  const h = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
  if (h < 1 / 6) return p + (q - p) * 6 * h;
  if (h < 1 / 2) return q;
  if (h < 2 / 3) return p + (q - p) * (2 / 3 - h) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): number[] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hueToRgb(p, q, h + 1 / 3), hueToRgb(p, q, h), hueToRgb(p, q, h - 1 / 3)];
}

/**
 * Lightens (positive tint) or darkens (negative tint) a colour the way Excel applies `tint`:
 * on the HSL lightness.
 *
 * @param hex - Colour as `RRGGBB`.
 * @param tint - Tint between -1 and 1; values outside are clamped.
 * @returns The tinted colour as `RRGGBB`.
 */
export function applyTint(hex: string, tint: number): string {
  const t = Math.max(-1, Math.min(1, tint));
  if (t === 0) return hex.toUpperCase();
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [h, s, l] = rgbToHsl(rgb);
  const lightness = t < 0 ? l * (1 + t) : l * (1 - t) + t;
  return hslToRgb(h, s, lightness)
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase();
}

/**
 * Resolves a SpreadsheetML colour element (`<color>`, `<fgColor>`, …) to a CSS colour.
 *
 * @param element - The colour element, or `null`.
 * @param context - Theme and indexed palettes.
 * @returns `#RRGGBB`, or `null` for missing, automatic or unresolvable colours.
 */
export function resolveColor(element: Element | null, context: ColorContext): string | null {
  if (!element || element.getAttribute("auto") === "1") return null;
  let hex: string | undefined;
  const rgb = element.getAttribute("rgb");
  const theme = numberAttribute(element, "theme");
  const indexed = numberAttribute(element, "indexed");
  if (rgb) hex = HEX.exec(rgb)?.[1];
  else if (theme !== undefined) hex = context.themeColors[theme];
  else if (indexed !== undefined) hex = context.indexedColors[indexed] ?? INDEXED_SYSTEM[indexed];
  if (!hex) return null;
  return `#${applyTint(hex, numberAttribute(element, "tint") ?? 0)}`;
}

/**
 * Reads the workbook's custom indexed palette (`<colors><indexedColors>` in styles.xml).
 *
 * @param stylesRoot - The `styleSheet` element, or `null`.
 * @returns The palette, or the default palette when the workbook does not override it.
 */
export function readIndexedColors(stylesRoot: Element | null): readonly string[] {
  const custom = childrenNamed(
    childNamed(childNamed(stylesRoot, "colors"), "indexedColors"),
    "rgbColor",
  ).map((element) => HEX.exec(element.getAttribute("rgb") ?? "")?.[1]);
  if (custom.length === 0) return DEFAULT_INDEXED_COLORS;
  return DEFAULT_INDEXED_COLORS.map((fallback, i) => custom[i] ?? fallback);
}

function schemeColor(element: Element | null): string | undefined {
  const srgb = childNamed(element, "srgbClr")?.getAttribute("val");
  const system = childNamed(element, "sysClr")?.getAttribute("lastClr");
  return HEX.exec(srgb ?? system ?? "")?.[1]?.toUpperCase();
}

/**
 * Reads the colour scheme of a theme part.
 *
 * @param xml - Text of `xl/theme/theme1.xml`, or `null` if the workbook has none.
 * @returns Twelve colours in SpreadsheetML theme index order (see {@link DEFAULT_THEME_COLORS});
 *   colours the theme does not define fall back to the Office defaults.
 * @throws {XlsxRenderError} `corrupt` if the XML is malformed.
 */
export function parseThemeColors(xml: string | null): readonly string[] {
  if (xml === null) return DEFAULT_THEME_COLORS;
  const root = parseXmlPart(xml, "theme");
  const scheme = root.getElementsByTagNameNS("*", "clrScheme")[0] ?? null;
  const names = [...SCHEME_ORDER, ...ACCENTS, "hlink", "folHlink"];
  return names.map((name, i) => schemeColor(childNamed(scheme, name)) ?? DEFAULT_THEME_COLORS[i]);
}
