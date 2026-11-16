import { readIndexedColors, resolveColor, type ColorContext } from "./colors";
import { builtInFormatCode, type FormatLocale } from "./numberFormat";
import { booleanAttribute, childNamed, childrenNamed, numberAttribute, parseXmlPart } from "./xml";

/** Font of a cell style. */
export interface CellFont {
  family: string;
  sizePt: number;
  bold: boolean;
  italic: boolean;
  underline: "none" | "single" | "double";
  strike: boolean;
  /** `#RRGGBB`, or `null` for automatic (black). */
  color: string | null;
}

/** Excel border line styles. */
export type BorderStyle =
  | "hair"
  | "thin"
  | "medium"
  | "thick"
  | "dashed"
  | "dotted"
  | "double"
  | "mediumDashed"
  | "dashDot"
  | "mediumDashDot"
  | "dashDotDot"
  | "mediumDashDotDot"
  | "slantDashDot";

/** One edge of a cell border. */
export interface BorderEdge {
  style: BorderStyle;
  /** `#RRGGBB`, or `null` for automatic (black). */
  color: string | null;
}

/** Everything that affects how a cell is drawn. */
export interface CellStyle {
  /** Excel number format code. */
  numberFormat: string;
  font: CellFont;
  /** Solid fill colour `#RRGGBB`, or `null` for no fill. */
  fill: string | null;
  border: {
    left: BorderEdge | null;
    right: BorderEdge | null;
    top: BorderEdge | null;
    bottom: BorderEdge | null;
  };
  /** Horizontal alignment; `general` aligns by value type. */
  horizontal: "general" | "left" | "center" | "right" | "justify";
  vertical: "top" | "center" | "bottom";
  wrap: boolean;
  /** Indent level (each level is about three characters wide). */
  indent: number;
}

/** The cell styles (`cellXfs`) of a workbook, indexed by a cell's `s` attribute. */
export interface StyleSheet {
  cellStyles: CellStyle[];
}

const DEFAULT_FONT: CellFont = {
  family: "Calibri",
  sizePt: 11,
  bold: false,
  italic: false,
  underline: "none",
  strike: false,
  color: null,
};

/** Style of cells without an `s` attribute when the workbook has no styles part. */
export const DEFAULT_CELL_STYLE: CellStyle = {
  numberFormat: "General",
  font: DEFAULT_FONT,
  fill: null,
  border: { left: null, right: null, top: null, bottom: null },
  horizontal: "general",
  vertical: "bottom",
  wrap: false,
  indent: 0,
};

const BORDER_STYLES = new Set<string>([
  "hair", "thin", "medium", "thick", "dashed", "dotted", "double", "mediumDashed", "dashDot",
  "mediumDashDot", "dashDotDot", "mediumDashDotDot", "slantDashDot",
]); // prettier-ignore

const HORIZONTAL: Record<string, CellStyle["horizontal"]> = {
  left: "left",
  center: "center",
  centerContinuous: "center",
  right: "right",
  justify: "justify",
  distributed: "justify",
  fill: "left",
};

const VERTICAL: Record<string, CellStyle["vertical"]> = {
  top: "top",
  center: "center",
  justify: "top",
  distributed: "top",
};

function valueOf(parent: Element | null, child: string): string | null {
  return childNamed(parent, child)?.getAttribute("val") ?? null;
}

/** `<b/>` means true; `<b val="0"/>` means false. */
function flag(font: Element, child: string): boolean {
  const element = childNamed(font, child);
  return element ? booleanAttribute(element, "val", true) : false;
}

function readFont(font: Element, colors: ColorContext): CellFont {
  const underline = childNamed(font, "u");
  const underlineValue = underline ? (underline.getAttribute("val") ?? "single") : "none";
  return {
    family: valueOf(font, "name") ?? DEFAULT_FONT.family,
    sizePt: numberAttribute(childNamed(font, "sz"), "val") ?? DEFAULT_FONT.sizePt,
    bold: flag(font, "b"),
    italic: flag(font, "i"),
    underline:
      underlineValue === "none"
        ? "none"
        : underlineValue.startsWith("double")
          ? "double"
          : "single",
    strike: flag(font, "strike"),
    color: resolveColor(childNamed(font, "color"), colors),
  };
}

function readFill(fill: Element, colors: ColorContext): string | null {
  const pattern = childNamed(fill, "patternFill");
  if (pattern?.getAttribute("patternType") !== "solid") return null;
  return (
    resolveColor(childNamed(pattern, "fgColor"), colors) ??
    resolveColor(childNamed(pattern, "bgColor"), colors)
  );
}

function readEdge(border: Element, side: string, colors: ColorContext): BorderEdge | null {
  const edge = childNamed(border, side);
  const style = edge?.getAttribute("style");
  if (!edge || !style || !BORDER_STYLES.has(style)) return null;
  return { style: style as BorderStyle, color: resolveColor(childNamed(edge, "color"), colors) };
}

function readBorder(border: Element, colors: ColorContext): CellStyle["border"] {
  // Strict OOXML and some writers use start/end instead of left/right.
  return {
    left: readEdge(border, "left", colors) ?? readEdge(border, "start", colors),
    right: readEdge(border, "right", colors) ?? readEdge(border, "end", colors),
    top: readEdge(border, "top", colors),
    bottom: readEdge(border, "bottom", colors),
  };
}

/**
 * Reads the cell styles of a workbook.
 *
 * @param xml - Text of `xl/styles.xml`, or `null` if the workbook has none.
 * @param themeColors - Theme colours (see `parseThemeColors`).
 * @param locale - Reader locale for the locale-dependent built-in number formats.
 * @returns The resolved cell styles; a single default style if there is no styles part.
 * @throws {XlsxRenderError} `corrupt` if the XML is malformed.
 */
export function parseStyles(
  xml: string | null,
  themeColors: readonly string[],
  locale: FormatLocale,
): StyleSheet {
  if (xml === null) return { cellStyles: [DEFAULT_CELL_STYLE] };
  const root = parseXmlPart(xml, "xl/styles.xml");
  const colors: ColorContext = { themeColors, indexedColors: readIndexedColors(root) };
  const customFormats = new Map<number, string>();
  for (const format of childrenNamed(childNamed(root, "numFmts"), "numFmt")) {
    const id = numberAttribute(format, "numFmtId");
    const code = format.getAttribute("formatCode");
    if (id !== undefined && code !== null) customFormats.set(id, code);
  }
  const fonts = childrenNamed(childNamed(root, "fonts"), "font").map((f) => readFont(f, colors));
  const fills = childrenNamed(childNamed(root, "fills"), "fill").map((f) => readFill(f, colors));
  const borders = childrenNamed(childNamed(root, "borders"), "border").map((b) =>
    readBorder(b, colors),
  );

  const cellStyles = childrenNamed(childNamed(root, "cellXfs"), "xf").map((xf): CellStyle => {
    const formatId = numberAttribute(xf, "numFmtId") ?? 0;
    const alignment = childNamed(xf, "alignment");
    return {
      numberFormat: customFormats.get(formatId) ?? builtInFormatCode(formatId, locale),
      font: fonts[numberAttribute(xf, "fontId") ?? 0] ?? fonts[0] ?? DEFAULT_FONT,
      fill: fills[numberAttribute(xf, "fillId") ?? 0] ?? null,
      border: borders[numberAttribute(xf, "borderId") ?? 0] ?? DEFAULT_CELL_STYLE.border,
      horizontal: HORIZONTAL[alignment?.getAttribute("horizontal") ?? ""] ?? "general",
      vertical: VERTICAL[alignment?.getAttribute("vertical") ?? ""] ?? "bottom",
      wrap: booleanAttribute(alignment, "wrapText", false),
      indent: Math.max(0, numberAttribute(alignment, "indent") ?? 0),
    };
  });
  return { cellStyles: cellStyles.length > 0 ? cellStyles : [DEFAULT_CELL_STYLE] };
}
