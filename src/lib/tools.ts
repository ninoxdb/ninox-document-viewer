import type { FieldType, FontStyle, HexColor } from "./model/types";

/** Tools that create annotations. */
export type AnnotationTool =
  | "highlight"
  | "underline"
  | "strikeout"
  | "squiggly"
  | "pen"
  | "marker"
  | "highlighter"
  | "line"
  | "arrow"
  | "square"
  | "circle"
  | "polygon"
  | "polyline"
  | "freetext"
  | "callout"
  | "note"
  | "insertText"
  | "replaceText"
  | "check"
  | "cross"
  | "date"
  | "stamp"
  | "signature"
  | "image";

/** Tools that place form fields. */
export type FieldTool = `field-${FieldType}`;

/** Every pointer tool of the viewer. */
export type Tool = "select" | "pan" | "eraser" | AnnotationTool | FieldTool;

/** Style a tool applies to the annotations it creates. */
export interface ToolStyle {
  color: HexColor;
  fillColor: HexColor | null;
  opacity: number;
  strokeWidth: number;
  dash: number[];
  font: FontStyle;
  textColor: HexColor;
}

/** Tools whose style the user can change and the app remembers. */
export const STYLED_TOOLS = [
  "highlight",
  "underline",
  "strikeout",
  "squiggly",
  "pen",
  "marker",
  "highlighter",
  "line",
  "arrow",
  "square",
  "circle",
  "polygon",
  "polyline",
  "freetext",
  "callout",
  "note",
  "insertText",
  "replaceText",
  "check",
  "cross",
  "date",
] as const satisfies readonly AnnotationTool[];

/** A tool from {@link STYLED_TOOLS}. */
export type StyledTool = (typeof STYLED_TOOLS)[number];

const font: FontStyle = { family: "Helvetica", size: 14, bold: false, italic: false };

const base: ToolStyle = {
  color: "#E44234",
  fillColor: null,
  opacity: 1,
  strokeWidth: 2,
  dash: [],
  font,
  textColor: "#1F2937",
};

/** Factory defaults per tool, used until the user changes a style. */
export const DEFAULT_TOOL_STYLES: Record<StyledTool, ToolStyle> = {
  highlight: { ...base, color: "#FFE14D", opacity: 1 },
  underline: { ...base, color: "#2563EB" },
  strikeout: { ...base, color: "#E44234" },
  squiggly: { ...base, color: "#E44234" },
  pen: { ...base, color: "#1F2937", strokeWidth: 2 },
  marker: { ...base, color: "#2563EB", strokeWidth: 5 },
  highlighter: { ...base, color: "#FFE14D", strokeWidth: 14, opacity: 0.45 },
  line: { ...base },
  arrow: { ...base },
  square: { ...base },
  circle: { ...base },
  polygon: { ...base },
  polyline: { ...base },
  freetext: { ...base, color: "#1F2937", strokeWidth: 0, textColor: "#1F2937" },
  callout: { ...base, color: "#1F2937", strokeWidth: 1, textColor: "#1F2937" },
  note: { ...base, color: "#FFC233" },
  // Acrobat-like blue for insert and replace marks (AP3.7).
  insertText: { ...base, color: "#1D4ED8" },
  replaceText: { ...base, color: "#1D4ED8" },
  check: { ...base, color: "#000000", strokeWidth: 1.5 },
  cross: { ...base, color: "#000000", strokeWidth: 1.5 },
  date: { ...base, color: "#1F2937", strokeWidth: 0, textColor: "#1F2937" },
};

/**
 * Tells whether a tool creates a form field.
 *
 * @param tool - Any tool.
 * @returns True for `field-*` tools.
 */
export function isFieldTool(tool: Tool): tool is FieldTool {
  return tool.startsWith("field-");
}

/**
 * Field type a field tool creates.
 *
 * @param tool - A `field-*` tool.
 * @returns The field type.
 */
export function fieldTypeOf(tool: FieldTool): FieldType {
  return tool.slice("field-".length) as FieldType;
}

/**
 * Tells whether a tool marks up selected text.
 *
 * @param tool - Any tool.
 * @returns True for highlight, underline, strike-out and squiggly.
 */
export function isTextMarkupTool(
  tool: Tool,
): tool is "highlight" | "underline" | "strikeout" | "squiggly" | "replaceText" {
  return (
    tool === "highlight" ||
    tool === "underline" ||
    tool === "strikeout" ||
    tool === "squiggly" ||
    tool === "replaceText"
  );
}

/**
 * Tells whether a tool draws free-hand strokes.
 *
 * @param tool - Any tool.
 * @returns True for pen, marker and highlighter.
 */
export function isInkTool(tool: Tool): tool is "pen" | "marker" | "highlighter" {
  return tool === "pen" || tool === "marker" || tool === "highlighter";
}

/**
 * Tells whether a tool is dragged out as a box or line.
 *
 * @param tool - Any tool.
 * @returns True for line, arrow, rectangle, ellipse, free text and callout.
 */
export function isDragTool(
  tool: Tool,
): tool is "line" | "arrow" | "square" | "circle" | "freetext" | "callout" {
  return (
    tool === "line" ||
    tool === "arrow" ||
    tool === "square" ||
    tool === "circle" ||
    tool === "freetext" ||
    tool === "callout"
  );
}

/** Tabs of the ribbon. */
export type RibbonTab = "view" | "annotate" | "draw" | "insert" | "sign" | "forms";

/** Tools each ribbon tab offers, in display order. */
export const TAB_TOOLS: Record<RibbonTab, Tool[]> = {
  view: ["select", "pan"],
  annotate: [
    "select",
    "highlight",
    "underline",
    "strikeout",
    "squiggly",
    "note",
    "freetext",
    "callout",
    "insertText",
    "replaceText",
    "stamp",
  ],
  draw: [
    "select",
    "pen",
    "marker",
    "highlighter",
    "eraser",
    "line",
    "arrow",
    "square",
    "circle",
    "polygon",
    "polyline",
  ],
  insert: ["select", "freetext", "image", "stamp", "signature"],
  sign: ["select", "freetext", "check", "cross", "date", "signature", "stamp"],
  forms: [
    "select",
    "field-text",
    "field-checkbox",
    "field-radio",
    "field-listbox",
    "field-combobox",
    "field-signature",
    "field-label",
  ],
};

/**
 * The tool to start a document with, from the tool and tab of the previous session.
 *
 * @param tool - Stored tool.
 * @param tab - Stored ribbon tab.
 * @param readOnly - The viewer is read-only.
 * @returns `tool` when the tab offers it and it places something on a click; otherwise `select`
 *   (stamp, signature and image first need a dialog or a file).
 */
export function restoredTool(tool: Tool, tab: RibbonTab, readOnly: boolean): Tool {
  const needsInput = tool === "stamp" || tool === "signature" || tool === "image";
  return !readOnly && !needsInput && TAB_TOOLS[tab].includes(tool) ? tool : "select";
}
