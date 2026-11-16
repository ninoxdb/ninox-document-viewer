import type { FontFamily, FontStyle, HexColor, PdfRect, Point } from "../model/types";

/** Text alignment of free text annotations. */
export type TextAlign = "left" | "center" | "right";

const HEX_COLOR_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Normalizes a CSS-style hex colour to `#RRGGBB` in upper case.
 *
 * @param value - Colour such as `#e44234`, `E44234` or `#fff`.
 * @returns The normalized colour, or `null` when `value` is not a hex colour.
 */
export function normalizeHexColor(value: string | null | undefined): HexColor | null {
  if (typeof value !== "string") return null;
  const match = HEX_COLOR_PATTERN.exec(value.trim());
  if (!match) return null;
  const digits = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
  return `#${digits.toUpperCase()}`;
}

/**
 * Converts colour components to `#RRGGBB`.
 *
 * @param components - Red, green and blue, each `0..1` when `scale` is 1 or `0..255` when it is 255.
 * @param scale - Maximum component value.
 * @returns The hex colour, or `null` unless exactly three finite components are given.
 */
export function rgbToHex(components: ArrayLike<number>, scale: 1 | 255): HexColor | null {
  if (components.length !== 3) return null;
  const parts: string[] = [];
  for (let i = 0; i < 3; i++) {
    const value = Number(components[i]);
    if (!Number.isFinite(value)) return null;
    const byte = Math.round(Math.min(Math.max(value / scale, 0), 1) * 255);
    parts.push(byte.toString(16).padStart(2, "0"));
  }
  return `#${parts.join("").toUpperCase()}`;
}

/**
 * Converts `#RRGGBB` to PDF colour operands in `0..1`, at most four decimals.
 *
 * @param color - Hex colour; invalid input yields black.
 * @returns Three components.
 */
export function hexToRgb(color: HexColor): [number, number, number] {
  const hex = normalizeHexColor(color) ?? "#000000";
  const component = (offset: number) =>
    Math.round((parseInt(hex.slice(offset, offset + 2), 16) / 255) * 10_000) / 10_000;
  return [component(1), component(3), component(5)];
}

/**
 * Extracts every number from a separated list such as `"1,2;3 4"`.
 *
 * @param value - List with `,`, `;` or whitespace separators.
 * @returns The numbers in order; empty when `value` is missing or contains a non-number.
 */
export function parseNumberList(value: string | null | undefined): number[] {
  if (typeof value !== "string") return [];
  const tokens = value.split(/[\s,;]+/).filter((token) => token !== "");
  const numbers = tokens.map(Number);
  return numbers.every(Number.isFinite) ? numbers : [];
}

/**
 * Parses a point list such as an XFDF ink gesture `"x,y;x,y"`.
 *
 * @param value - Alternating x and y coordinates.
 * @returns The points; empty when the list is missing, invalid or has an odd count.
 */
export function parsePointList(value: string | null | undefined): Point[] {
  const numbers = parseNumberList(value);
  if (numbers.length % 2 !== 0) return [];
  const points: Point[] = [];
  for (let i = 0; i < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
  return points;
}

/**
 * Builds a normalized rectangle from two corners.
 *
 * @param values - `[x1, y1, x2, y2]` in any corner order.
 * @returns `[minX, minY, maxX, maxY]`, or `null` unless four finite numbers are given.
 */
export function toRect(values: ArrayLike<number> | null | undefined): PdfRect | null {
  if (!values || values.length !== 4) return null;
  const [x1, y1, x2, y2] = Array.from(values, Number);
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
}

/**
 * Computes the bounding box of points.
 *
 * @param points - Points in PDF user space.
 * @returns The bounding rectangle, or `null` for an empty list.
 */
export function boundingRect(points: readonly Point[]): PdfRect | null {
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * Formats a number for XFDF attributes. `String()` keeps full double precision,
 * so parsing the result gives back the identical number.
 *
 * @param value - Number to format.
 * @returns Decimal string representation.
 */
export function formatNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

/**
 * Formats a point list as XFDF `"x,y;x,y"`.
 *
 * @param points - Points to format.
 * @returns The formatted list.
 */
export function formatPointList(points: readonly Point[]): string {
  return points.map((p) => `${formatNumber(p.x)},${formatNumber(p.y)}`).join(";");
}

interface FontFace {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

/** AcroForm resource names of the standard 14 fonts as used in `/DA` strings. */
const STANDARD_FONT_ALIASES: Record<string, FontFace> = {
  Helv: { family: "Helvetica", bold: false, italic: false },
  HeBo: { family: "Helvetica", bold: true, italic: false },
  HeOb: { family: "Helvetica", bold: false, italic: true },
  HeBO: { family: "Helvetica", bold: true, italic: true },
  TiRo: { family: "Times", bold: false, italic: false },
  TiBo: { family: "Times", bold: true, italic: false },
  TiIt: { family: "Times", bold: false, italic: true },
  TiBI: { family: "Times", bold: true, italic: true },
  Cour: { family: "Courier", bold: false, italic: false },
  CoBo: { family: "Courier", bold: true, italic: false },
  CoOb: { family: "Courier", bold: false, italic: true },
  CoBO: { family: "Courier", bold: true, italic: true },
};

/**
 * Maps a PDF or CSS font name to one of the supported families.
 *
 * @param name - Font name such as `Helv`, `Times-BoldItalic` or `Courier New`.
 * @returns Family and style flags; unknown fonts fall back to regular Helvetica.
 */
export function fontFaceFromName(name: string): FontFace {
  const alias = STANDARD_FONT_ALIASES[name];
  if (alias) return { ...alias };
  const family: FontFamily = /cour|mono/i.test(name)
    ? "Courier"
    : /times|serif|tiro/i.test(name) && !/sans/i.test(name)
      ? "Times"
      : "Helvetica";
  return { family, bold: /bold/i.test(name), italic: /italic|oblique/i.test(name) };
}

/** Values read from a PDF default appearance string such as `/Helv 12 Tf 1 0 0 rg`. */
export interface DefaultAppearance {
  fontName?: string;
  fontSize?: number;
  /** Fill colour (`rg` / `g` / `k`), used for text. */
  textColor?: HexColor;
  /** Stroke colour (`RG` / `G` / `K`), used for borders. */
  strokeColor?: HexColor;
}

function colorFromOperands(operator: string, operands: number[]): HexColor | null {
  switch (operator.toLowerCase()) {
    case "g":
      return operands.length === 1 ? rgbToHex([operands[0], operands[0], operands[0]], 1) : null;
    case "rg":
      return rgbToHex(operands, 1);
    default: {
      if (operands.length !== 4) return null;
      const [c, m, y, k] = operands;
      return rgbToHex([(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)], 1);
    }
  }
}

/**
 * Parses a PDF default appearance (`/DA`) string.
 *
 * @param value - Content stream fragment such as `/Helv 12 Tf 1 0 0 rg`.
 * @returns The font and colours found; empty for missing input.
 * @example
 * parseDefaultAppearance("/Helv 12 Tf 1 0 0 rg"); // { fontName: "Helv", fontSize: 12, textColor: "#FF0000" }
 */
export function parseDefaultAppearance(value: string | null | undefined): DefaultAppearance {
  const result: DefaultAppearance = {};
  if (typeof value !== "string") return result;
  const tokens = value.trim().split(/\s+/);
  let operands: string[] = [];
  for (const token of tokens) {
    if (token === "Tf") {
      const [font, size] = operands.slice(-2);
      if (font?.startsWith("/")) result.fontName = font.slice(1);
      if (Number.isFinite(Number(size)) && Number(size) > 0) result.fontSize = Number(size);
    } else if (/^(g|rg|k)$/i.test(token)) {
      const color = colorFromOperands(token, operands.map(Number));
      if (color && token === token.toLowerCase()) result.textColor = color;
      if (color && token !== token.toLowerCase()) result.strokeColor = color;
    } else {
      operands.push(token);
      continue;
    }
    operands = [];
  }
  return result;
}

const DA_FONT_NAMES: Record<FontFamily, string> = {
  Helvetica: "Helv",
  Times: "TiRo",
  Courier: "Cour",
};

/**
 * Formats a PDF default appearance string for free text annotations.
 *
 * @param font - Font settings; only family and size are encoded.
 * @param textColor - Text colour.
 * @returns String such as `/Helv 12 Tf 1 0 0 rg`.
 */
export function formatDefaultAppearance(font: FontStyle, textColor: HexColor): string {
  const [r, g, b] = hexToRgb(textColor);
  return `/${DA_FONT_NAMES[font.family]} ${formatNumber(font.size)} Tf ${r} ${g} ${b} rg`;
}

/** Values read from an XFDF/PDF default style (`/DS`) CSS string. */
export interface DefaultStyle {
  family?: FontFamily;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  align?: TextAlign;
  color?: HexColor;
}

const ALIGNMENTS: Record<string, TextAlign> = {
  left: "left",
  start: "left",
  center: "center",
  centered: "center",
  right: "right",
  end: "right",
};

/**
 * Maps CSS and XFDF alignment keywords to a text alignment.
 *
 * @param value - Keyword such as `left`, `center`, `centered` or `right`.
 * @returns The alignment, or `undefined` for unknown values.
 */
export function parseAlign(value: string | null | undefined): TextAlign | undefined {
  return typeof value === "string" ? ALIGNMENTS[value.trim().toLowerCase()] : undefined;
}

function parseFontSize(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)(pt|px)?$/i.exec(value.trim());
  return match ? Number(match[1]) : undefined;
}

function applyFontShorthand(value: string, style: DefaultStyle): void {
  const familyParts: string[] = [];
  for (const token of value.trim().split(/\s+/)) {
    const size = parseFontSize(token);
    if (/^bold$/i.test(token)) style.bold = true;
    else if (/^(italic|oblique)$/i.test(token)) style.italic = true;
    else if (/^normal$/i.test(token)) continue;
    else if (size !== undefined) style.size = size;
    else familyParts.push(token.replace(/['",]/g, ""));
  }
  if (familyParts.length > 0) style.family = fontFaceFromName(familyParts.join(" ")).family;
}

/**
 * Parses a default style string such as `font: Helvetica 12pt; text-align:left; color:#E44234`.
 *
 * @param value - CSS declarations separated by `;`.
 * @returns The recognized properties; empty for missing input.
 */
export function parseDefaultStyle(value: string | null | undefined): DefaultStyle {
  const style: DefaultStyle = {};
  if (typeof value !== "string") return style;
  for (const declaration of value.split(";")) {
    const separator = declaration.indexOf(":");
    if (separator < 0) continue;
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const propertyValue = declaration.slice(separator + 1).trim();
    switch (property) {
      case "font":
        applyFontShorthand(propertyValue, style);
        break;
      case "font-family":
        style.family = fontFaceFromName(propertyValue.replace(/['"]/g, "")).family;
        break;
      case "font-size":
        style.size = parseFontSize(propertyValue);
        break;
      case "font-weight":
        style.bold = /bold|[6-9]00/i.test(propertyValue);
        break;
      case "font-style":
        style.italic = /italic|oblique/i.test(propertyValue);
        break;
      case "text-align":
        style.align = parseAlign(propertyValue);
        break;
      case "color":
        style.color = normalizeHexColor(propertyValue) ?? undefined;
        break;
    }
  }
  return style;
}

/**
 * Formats a default style string in the form stored XFDF uses.
 *
 * @param font - Font settings.
 * @param align - Horizontal alignment.
 * @param textColor - Text colour.
 * @returns CSS declarations such as `font: Helvetica 12pt; text-align: left; color: #E44234`.
 */
export function formatDefaultStyle(font: FontStyle, align: TextAlign, textColor: HexColor): string {
  const parts = [`font: ${font.family} ${formatNumber(font.size)}pt`];
  if (font.bold) parts.push("font-weight: bold");
  if (font.italic) parts.push("font-style: italic");
  parts.push(`text-align: ${align}`, `color: ${textColor}`);
  return parts.join("; ");
}
