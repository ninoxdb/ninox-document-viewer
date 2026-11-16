import { boundsOf, quadPointsBounds, rectFromPoints } from "../geometry";
import { createId } from "../model/id";
import type {
  CaretAnnotation,
  FieldType,
  FormWidget,
  FreeTextAnnotation,
  InkAnnotation,
  LineAnnotation,
  NoteAnnotation,
  PdfRect,
  Point,
  PolyAnnotation,
  ShapeAnnotation,
  StampAnnotation,
  StampAppearance,
  TextMarkupAnnotation,
} from "../model/types";
import type { ToolStyle } from "../tools";
import { computeBounds, fitCallout } from "./ops";

/** Who creates an annotation and when. */
export interface CreationContext {
  pageId: string;
  author: string;
  /** Host user id stored with the annotation, if the host passed one. */
  authorId?: string;
  now: string;
}

function base(ctx: CreationContext, style: ToolStyle, rect: PdfRect, subject: string) {
  return {
    id: createId(),
    pageId: ctx.pageId,
    rect,
    color: style.color,
    opacity: style.opacity,
    author: ctx.author,
    ...(ctx.authorId ? { authorId: ctx.authorId } : {}),
    subject,
    contents: "",
    createdAt: ctx.now,
    modifiedAt: ctx.now,
    status: "none" as const,
    replies: [],
    locked: false,
  };
}

/**
 * Creates a text markup annotation from selected text quads.
 *
 * @param ctx - Page, author and timestamp.
 * @param type - Markup kind.
 * @param style - Tool style.
 * @param quadPoints - Quads in TL, TR, BL, BR order.
 * @param text - The marked text.
 * @returns The new annotation.
 */
export function createTextMarkup(
  ctx: CreationContext,
  type: TextMarkupAnnotation["type"],
  style: ToolStyle,
  quadPoints: number[],
  text: string,
): TextMarkupAnnotation {
  const subjects = {
    highlight: "Highlight",
    underline: "Underline",
    strikeout: "Strikeout",
    squiggly: "Squiggly",
  };
  return {
    ...base(ctx, style, quadPointsBounds(quadPoints), subjects[type]),
    type,
    quadPoints,
    text,
  };
}

/**
 * Creates a free-hand drawing.
 *
 * @param ctx - Page, author and timestamp.
 * @param style - Tool style.
 * @param strokes - One or more strokes with at least one point in total.
 * @returns The new annotation.
 */
export function createInk(
  ctx: CreationContext,
  style: ToolStyle,
  strokes: Point[][],
): InkAnnotation {
  return {
    ...base(ctx, style, boundsOf(strokes.flat(), style.strokeWidth / 2 + 1), "Free Hand"),
    type: "ink",
    strokes,
    strokeWidth: style.strokeWidth,
  };
}

/**
 * Creates a line or arrow.
 *
 * @param ctx - Page, author and timestamp.
 * @param style - Tool style.
 * @param start - Start point.
 * @param end - End point.
 * @param arrow - Adds an open arrow head at the end.
 * @returns The new annotation.
 */
export function createLine(
  ctx: CreationContext,
  style: ToolStyle,
  start: Point,
  end: Point,
  arrow: boolean,
): LineAnnotation {
  const line: LineAnnotation = {
    ...base(ctx, style, rectFromPoints(start, end), arrow ? "Arrow" : "Line"),
    type: "line",
    start,
    end,
    strokeWidth: style.strokeWidth,
    lineStart: "None",
    lineEnd: arrow ? "OpenArrow" : "None",
    dash: style.dash,
    fillColor: style.fillColor,
  };
  return { ...line, rect: computeBounds(line) };
}

/**
 * Creates a rectangle or ellipse.
 *
 * @param ctx - Page, author and timestamp.
 * @param type - `square` or `circle`.
 * @param style - Tool style.
 * @param rect - Bounding rectangle.
 * @returns The new annotation.
 */
export function createShape(
  ctx: CreationContext,
  type: ShapeAnnotation["type"],
  style: ToolStyle,
  rect: PdfRect,
): ShapeAnnotation {
  return {
    ...base(ctx, style, rect, type === "square" ? "Rectangle" : "Ellipse"),
    type,
    strokeWidth: style.strokeWidth,
    fillColor: style.fillColor,
    dash: style.dash,
  };
}

/**
 * Creates a polygon or polyline.
 *
 * @param ctx - Page, author and timestamp.
 * @param type - `polygon` (closed) or `polyline` (open).
 * @param style - Tool style.
 * @param vertices - At least two vertices.
 * @returns The new annotation.
 */
export function createPoly(
  ctx: CreationContext,
  type: PolyAnnotation["type"],
  style: ToolStyle,
  vertices: Point[],
): PolyAnnotation {
  return {
    ...base(
      ctx,
      style,
      boundsOf(vertices, style.strokeWidth / 2 + 1),
      type === "polygon" ? "Polygon" : "Polyline",
    ),
    type,
    vertices,
    strokeWidth: style.strokeWidth,
    fillColor: style.fillColor,
    dash: style.dash,
  };
}

/**
 * Creates a text box.
 *
 * @param ctx - Page, author and timestamp.
 * @param style - Tool style; `color` is the border colour.
 * @param rect - Box rectangle.
 * @param text - Initial text.
 * @returns The new annotation.
 */
export function createFreeText(
  ctx: CreationContext,
  style: ToolStyle,
  rect: PdfRect,
  text: string,
): FreeTextAnnotation {
  return {
    ...base(ctx, style, rect, "Free Text"),
    type: "freetext",
    text,
    font: style.font,
    textColor: style.textColor,
    align: "left",
    fillColor: style.fillColor,
    borderWidth: style.strokeWidth,
  };
}

/** Size of a text box placed with a click (Text and Callout tools). */
export const CLICK_BOX = { width: 200, height: 30 };

/**
 * Creates a callout: a text box with a leader line ending in an open arrow at `tip` (AP2.1).
 *
 * @param ctx - Page, author and timestamp.
 * @param style - Tool style; `color` is the border and line colour.
 * @param tip - The point annotated.
 * @param at - Where the drag ended; the box corner nearest the tip goes there. `null` (a click)
 *   puts the box's lower-left corner 60 pt up and right of the tip.
 * @returns The new callout, its `rect` being the text box.
 */
export function createCallout(
  ctx: CreationContext,
  style: ToolStyle,
  tip: Point,
  at: Point | null,
): FreeTextAnnotation {
  const { width, height } = CLICK_BOX;
  const anchor = at ?? { x: tip.x + 60, y: tip.y + 60 };
  const left = anchor.x >= tip.x ? anchor.x : anchor.x - width;
  const bottom = anchor.y >= tip.y ? anchor.y : anchor.y - height;
  const toLeft = tip.x <= left;
  const end = { x: toLeft ? left : left + width, y: bottom + height / 2 };
  const knee = { x: end.x + (toLeft ? -15 : 15), y: end.y };
  return fitCallout({
    ...createFreeText(ctx, style, [left, bottom, left + width, bottom + height], ""),
    subject: "Callout",
    callout: { tip, knee, end, lineEnd: "OpenArrow", rd: [0, 0, 0, 0] },
  });
}

/**
 * Creates an insert caret, or a replace mark when `replaced` quads are given (AP3).
 *
 * @param ctx - Page, author and timestamp.
 * @param style - Tool style.
 * @param x - Horizontal centre of the caret.
 * @param bottom - Bottom of the text line.
 * @param top - Top of the text line.
 * @param replaced - Quads of the text to replace.
 * @returns The new caret with an empty comment.
 */
export function createCaret(
  ctx: CreationContext,
  style: ToolStyle,
  x: number,
  bottom: number,
  top: number,
  replaced?: number[],
): CaretAnnotation {
  const half = Math.max(3, (top - bottom) * 0.3);
  return {
    ...base(
      ctx,
      style,
      [x - half, bottom, x + half, top],
      replaced ? "Replace Text" : "Insert Text",
    ),
    type: "caret",
    symbol: replaced ? "None" : "P",
    rd: [0, 0, 0, 0],
    ...(replaced ? { replaced: { quadPoints: replaced } } : {}),
  };
}

/** Unit-square strokes (y down) of the Fill & Sign marks. */
const MARK_STROKES: Record<"check" | "cross", Point[][]> = {
  check: [
    [
      { x: 0.1, y: 0.55 },
      { x: 0.4, y: 0.85 },
      { x: 0.9, y: 0.15 },
    ],
  ],
  cross: [
    [
      { x: 0.15, y: 0.15 },
      { x: 0.85, y: 0.85 },
    ],
    [
      { x: 0.85, y: 0.15 },
      { x: 0.15, y: 0.85 },
    ],
  ],
};

/** Size of a check or cross mark in PDF units. */
export const MARK_SIZE = 14;

/**
 * Creates a Fill & Sign check or cross: an ink stamp centred on a point (AP4.2).
 *
 * @param ctx - Page, author and timestamp.
 * @param kind - `check` or `cross`.
 * @param style - Tool style; `color` and `strokeWidth` are used.
 * @param center - Centre point.
 * @returns The new stamp with the subject "Check" or "Cross".
 */
export function createMark(
  ctx: CreationContext,
  kind: "check" | "cross",
  style: ToolStyle,
  center: Point,
): StampAnnotation {
  const appearance: StampAppearance = {
    kind: "ink",
    strokes: MARK_STROKES[kind],
    color: style.color,
    strokeWidth: style.strokeWidth,
    aspectRatio: 1,
  };
  return {
    ...createStamp(ctx, appearance, center, MARK_SIZE, MARK_SIZE, false),
    subject: kind === "check" ? "Check" : "Cross",
  };
}

/** Size of a sticky note icon in PDF units. */
export const NOTE_SIZE = 24;

/**
 * Creates a sticky note whose icon's top-left corner is at `at`.
 *
 * @param ctx - Page, author and timestamp.
 * @param style - Tool style.
 * @param at - Top-left corner of the icon.
 * @param contents - Comment text.
 * @returns The new annotation.
 */
export function createNote(
  ctx: CreationContext,
  style: ToolStyle,
  at: Point,
  contents: string,
): NoteAnnotation {
  return {
    ...base(ctx, style, [at.x, at.y - NOTE_SIZE, at.x + NOTE_SIZE, at.y], "Note"),
    type: "note",
    icon: "Comment",
    contents,
  };
}

/**
 * Creates a stamp or placed signature centred on a point.
 *
 * @param ctx - Page, author and timestamp.
 * @param appearance - What the stamp shows.
 * @param center - Centre point.
 * @param width - Width in PDF units.
 * @param height - Height in PDF units.
 * @param isSignature - Marks the stamp as a signature.
 * @returns The new annotation.
 */
export function createStamp(
  ctx: CreationContext,
  appearance: StampAppearance,
  center: Point,
  width: number,
  height: number,
  isSignature: boolean,
): StampAnnotation {
  const rect: PdfRect = [
    center.x - width / 2,
    center.y - height / 2,
    center.x + width / 2,
    center.y + height / 2,
  ];
  const color = appearance.kind === "image" ? "#000000" : appearance.color;
  return {
    ...base(
      ctx,
      { ...defaultStyleForStamp, color },
      rect,
      isSignature ? "Signature" : appearance.kind === "text" ? appearance.label : "Stamp",
    ),
    type: "stamp",
    appearance,
    isSignature,
    rotation: 0,
  };
}

const defaultStyleForStamp: ToolStyle = {
  color: "#000000",
  fillColor: null,
  opacity: 1,
  strokeWidth: 1,
  dash: [],
  font: { family: "Helvetica", size: 12, bold: false, italic: false },
  textColor: "#000000",
};

/** Default size of new form fields per type, in PDF units. */
export const FIELD_SIZES: Record<FieldType, { width: number; height: number }> = {
  text: { width: 160, height: 22 },
  // 1.2 × the default font size 10 (spec-form-designer FD4).
  checkbox: { width: 12, height: 12 },
  radio: { width: 12, height: 12 },
  listbox: { width: 140, height: 70 },
  combobox: { width: 140, height: 22 },
  signature: { width: 180, height: 50 },
  label: { width: 80, height: 16 },
};

/** Default font size of a new check box, radio button or label. */
export const DEFAULT_BOX_FONT_SIZE = 10;

/**
 * Creates a form field widget.
 *
 * @param pageId - Page to place it on.
 * @param type - Field type.
 * @param rect - Widget rectangle.
 * @param name - Unique field name (radio widgets share their group name).
 * @param exportValue - On-value of checkboxes and radio buttons; distinct per radio in a group.
 * @returns The new widget.
 */
export function createWidget(
  pageId: string,
  type: FieldType,
  rect: PdfRect,
  name: string,
  exportValue = "Yes",
): FormWidget {
  const choice = type === "listbox" || type === "combobox";
  const label = type === "label";
  return {
    id: createId(),
    pageId,
    rect,
    name,
    type,
    options: choice ? ["Option 1", "Option 2", "Option 3"] : [],
    exportValue,
    multiSelect: false,
    multiline: false,
    editable: false,
    required: false,
    readOnly: false,
    maxLength: null,
    fontSize: label || type === "checkbox" || type === "radio" ? DEFAULT_BOX_FONT_SIZE : 11,
    textColor: "#000000",
    backgroundColor: label ? null : "#EEF3FF",
    borderColor: label ? null : "#5B7BD5",
    tooltip: "",
    ...(label ? { text: "Label", readOnly: true } : {}),
  };
}

/**
 * Picks the first unused field name like `Text 3`.
 *
 * @param prefix - Name prefix, e.g. `Text`.
 * @param taken - Names already used in the document.
 * @returns A name not in `taken`.
 */
export function uniqueFieldName(prefix: string, taken: ReadonlySet<string>): string {
  for (let i = 1; ; i++) {
    const name = `${prefix} ${i}`;
    if (!taken.has(name)) return name;
  }
}
