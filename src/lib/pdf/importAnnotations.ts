import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFObject,
} from "@cantoo/pdf-lib";
import { parsePdfDate } from "../model/pdfDate";
import type {
  Annotation,
  FieldType,
  FieldValue,
  FontStyle,
  FormWidget,
  HexColor,
  LineEnding,
  NoteIcon,
  PageRef,
  PdfExtras,
  PdfRect,
  Point,
  Reply,
  ReviewStatus,
  StampAnnotation,
} from "../model/types";
import { isSigningLine, isStampAppearance } from "../xfdf/ndvData";
import {
  fontFaceFromName,
  parseDefaultAppearance,
  parseDefaultStyle,
  rgbToHex,
  toRect,
  type TextAlign,
} from "../xfdf/values";

/**
 * The subset of pdf.js `page.getAnnotations()` items this module reads
 * (pdf.js 6.x). pdf.js does not export types for them, so every item is
 * validated by {@link toPdfJsAnnotation} first.
 */
export interface PdfJsAnnotation {
  /** Object reference, e.g. `"12R"` (gen 0) or `"12R3"` (gen 3). */
  id: string;
  /** PDF `/Subtype` such as `Highlight` or `Widget`. */
  subtype: string;
  rect: PdfRect | null;
  /** RGB, 0..255. `null` when `/C` is absent. */
  color: HexColor | null;
  /** `/CA`; pdf.js only reports it for ink and highlight annotations. */
  opacity: number | null;
  /** `/F` bit field. */
  annotationFlags: number;
  borderStyle: { width: number; rawWidth: number; style: number; dashArray: number[] } | null;
  /** Normalized by pdf.js to TL, TR, BL, BR per quad. */
  quadPoints: number[] | null;
  inkLists: number[][];
  vertices: number[] | null;
  lineCoordinates: number[] | null;
  lineEndings: string[];
  contents: string;
  title: string;
  creationDate: string | null;
  modificationDate: string | null;
  overlaidText: string;
  /** Icon of text annotations; `"NoIcon"` when the annotation has an appearance stream. */
  name: string | null;
  inReplyTo: string | null;
  replyType: string | null;
  state: string | null;
  stateModel: string | null;
  popupRef: string | null;
  defaultAppearanceData: { fontName: string; fontSize: number; fontColor: HexColor | null } | null;
  hidden: boolean;
  fieldName: string;
  fieldValue: string | string[] | null;
  fieldType: string | null;
  fieldFlags: number;
  checkBox: boolean;
  radioButton: boolean;
  pushButton: boolean;
  buttonValue: string | null;
  exportValue: string | null;
  options: { exportValue: string; displayValue: string }[];
  combo: boolean;
  multiSelect: boolean;
  multiLine: boolean;
  readOnly: boolean;
  required: boolean;
  maxLen: number;
  alternativeText: string;
  backgroundColor: HexColor | null;
  borderColor: HexColor | null;
}

/**
 * Annotation dictionary entries pdf.js does not report, read with pdf-lib by
 * {@link readAnnotationExtras}. Keyed by pdf.js id.
 */
export interface PdfAnnotationExtras {
  /** `/NM`, the annotation name used by XFDF. */
  name?: string;
  /** `/Subj`. */
  subject?: string;
  /** `/IC`; `null` when present but empty (explicitly transparent). */
  interiorColor?: HexColor | null;
  /** `/CA`. */
  opacity?: number;
  /** `/Name` (note icon), also when the annotation has an appearance stream. */
  icon?: string;
  /** `/Q`: 0 left, 1 centre, 2 right. */
  align?: number;
  /** `/DS` default style. */
  defaultStyle?: string;
  /** `/DA` default appearance. */
  defaultAppearance?: string;
  /** `/NdvAuthorId`, the host user id this viewer writes next to the author name `/T`. */
  authorId?: string;
  /** `/BS /W` or `/Border [h v w]`; distinguishes an explicit 0 from a missing entry. */
  borderWidth?: number;
  /** `/Subtype`, e.g. `Stamp` or `Widget`. */
  subtype?: string;
  /** Valid `/NdvStamp` payload of a stamp this viewer wrote (EF7); without it the stamp stays with pdf.js. */
  stamp?: Pick<StampAnnotation, "appearance" | "isSignature" | "rotation" | "signingLine">;
  /** `/CL` callout line of a free text, 4 or 6 numbers. */
  callout?: number[];
  /** `/LE` as a single name (free text callouts; lines use an array). */
  lineEnd?: string;
  /** `/Sy` caret symbol. */
  symbol?: string;
  /** Entries passed through verbatim on export (D-5). */
  pdfExtras?: PdfExtras;
  /**
   * The annotation has an `/AP /N` and detail the writer cannot reproduce (D-5): rewriting it
   * would change how it looks, so it must not be embedded and is flattened on structural save.
   */
  foreign?: boolean;
  /** `/NM` is listed in the catalog's `/NdvBurned`: already drawn into the page (LC9), so dropped. */
  burned?: true;
  /** `/NdvLabel` of a widget this viewer wrote as a label: `true`, or the pdf.js id of the captioned box (FD3/FD4). */
  label?: true | string;
}

/** Result of {@link importPageAnnotations}. */
export interface PageImport {
  annotations: Annotation[];
  widgets: FormWidget[];
  formValues: Record<string, FieldValue>;
  /** pdf.js ids of everything turned into model objects; strip these before rendering. */
  importedIds: string[];
  /** Model ids of annotations and replies that got a fallback id instead of their `/NM`. */
  unnamedIds: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** pdf.js passes some strings raw; earlier versions of this viewer wrote these as UTF-16BE with BOM. */
function rawText(value: unknown): string | null {
  const s = str(value);
  if (s === null || !s.startsWith("\u00fe\u00ff")) return s;
  let out = "";
  for (let i = 2; i + 1 < s.length; i += 2) {
    out += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
  }
  return out;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Accepts arrays, typed arrays (pdf.js uses Float32Array) and index-keyed objects. */
function numbers(value: unknown): number[] | null {
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const list = Array.from(value as ArrayLike<unknown>, Number);
    return list.every(Number.isFinite) ? list : null;
  }
  if (isRecord(value) && "0" in value) {
    const list = Object.keys(value)
      .filter((key) => /^\d+$/.test(key))
      .sort((a, b) => Number(a) - Number(b))
      .map((key) => Number(value[key]));
    return list.every(Number.isFinite) ? list : null;
  }
  return null;
}

function color255(value: unknown): HexColor | null {
  const list = numbers(value);
  return list ? rgbToHex(list, 255) : null;
}

function textOf(value: unknown): string {
  return isRecord(value) ? (str(value.str) ?? "") : "";
}

function readBorderStyle(value: unknown): PdfJsAnnotation["borderStyle"] {
  if (!isRecord(value)) return null;
  return {
    width: num(value.width) ?? 1,
    rawWidth: num(value.rawWidth) ?? 1,
    style: num(value.style) ?? 1,
    dashArray: numbers(value.dashArray) ?? [],
  };
}

function readDefaultAppearanceData(value: unknown): PdfJsAnnotation["defaultAppearanceData"] {
  if (!isRecord(value)) return null;
  return {
    fontName: str(value.fontName) ?? "",
    fontSize: num(value.fontSize) ?? 0,
    fontColor: color255(value.fontColor),
  };
}

function readFieldValue(value: unknown): string | string[] | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return null;
}

function readOptions(value: unknown): PdfJsAnnotation["options"] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((option) => {
    const exportValue = str(option.exportValue) ?? str(option.displayValue) ?? "";
    return { exportValue, displayValue: str(option.displayValue) ?? exportValue };
  });
}

/**
 * Validates one item of pdf.js `page.getAnnotations()`.
 *
 * @param item - Untyped pdf.js annotation data.
 * @returns The fields this module reads, or `null` when `item` has no `id` or `subtype`.
 */
export function toPdfJsAnnotation(item: unknown): PdfJsAnnotation | null {
  if (!isRecord(item)) return null;
  const id = str(item.id);
  const subtype = str(item.subtype);
  if (!id || !subtype) return null;
  const inkLists = Array.isArray(item.inkLists)
    ? item.inkLists.map(numbers).filter((list): list is number[] => list !== null)
    : [];
  return {
    id,
    subtype,
    rect: toRect(numbers(item.rect)),
    color: color255(item.color),
    opacity: num(item.opacity),
    annotationFlags: num(item.annotationFlags) ?? 0,
    borderStyle: readBorderStyle(item.borderStyle),
    quadPoints: numbers(item.quadPoints),
    inkLists,
    vertices: numbers(item.vertices),
    lineCoordinates: numbers(item.lineCoordinates),
    lineEndings: Array.isArray(item.lineEndings) ? item.lineEndings.map((e) => String(e)) : [],
    contents: textOf(item.contentsObj),
    title: textOf(item.titleObj),
    creationDate: str(item.creationDate),
    modificationDate: str(item.modificationDate),
    overlaidText: str(item.overlaidText) ?? "",
    name: str(item.name),
    inReplyTo: str(item.inReplyTo),
    replyType: str(item.replyType),
    state: rawText(item.state),
    stateModel: rawText(item.stateModel),
    popupRef: str(item.popupRef),
    defaultAppearanceData: readDefaultAppearanceData(item.defaultAppearanceData),
    hidden: item.hidden === true,
    fieldName: str(item.fieldName) ?? "",
    fieldValue: readFieldValue(item.fieldValue),
    fieldType: str(item.fieldType),
    fieldFlags: num(item.fieldFlags) ?? 0,
    checkBox: item.checkBox === true,
    radioButton: item.radioButton === true,
    pushButton: item.pushButton === true,
    buttonValue: str(item.buttonValue),
    exportValue: str(item.exportValue),
    options: readOptions(item.options),
    combo: item.combo === true,
    multiSelect: item.multiSelect === true,
    multiLine: item.multiLine === true,
    readOnly: item.readOnly === true,
    required: item.required === true,
    maxLen: num(item.maxLen) ?? 0,
    alternativeText: str(item.alternativeText) ?? "",
    backgroundColor: color255(item.backgroundColor),
    borderColor: color255(item.borderColor),
  };
}

const LINE_ENDINGS: readonly LineEnding[] = [
  "None",
  "Square",
  "Circle",
  "Diamond",
  "OpenArrow",
  "ClosedArrow",
  "Butt",
  "ROpenArrow",
  "RClosedArrow",
  "Slash",
];

const NOTE_ICONS: readonly NoteIcon[] = [
  "Comment",
  "Note",
  "Help",
  "Insert",
  "Key",
  "NewParagraph",
  "Paragraph",
];

const MARKUP_TYPES = {
  Highlight: "highlight",
  Underline: "underline",
  StrikeOut: "strikeout",
  Squiggly: "squiggly",
} as const;

const LOCKED_FLAG = 1 << 7;
const COMBO_EDIT_FLAG = 1 << 18;
const DASHED_BORDER_STYLE = 2;
const ALIGNMENTS: readonly TextAlign[] = ["left", "center", "right"];

/** Float32 values from pdf.js carry noise in the 7th digit; 0.001 pt is far below visible. */
const round = (value: number): number => Math.round(value * 1000) / 1000;

function toPoints(list: readonly number[]): Point[] {
  const points: Point[] = [];
  for (let i = 0; i + 1 < list.length; i += 2)
    points.push({ x: round(list[i]), y: round(list[i + 1]) });
  return points;
}

/**
 * Rewrites quadrilaterals to top-left, top-right, bottom-left, bottom-right
 * using each quad's bounding box. pdf.js 6 already does this; older versions and
 * other producers emit other vertex orders.
 */
function normalizeQuadPoints(list: readonly number[]): number[] {
  const result: number[] = [];
  for (let i = 0; i + 7 < list.length; i += 8) {
    const xs = [list[i], list[i + 2], list[i + 4], list[i + 6]].map(round);
    const ys = [list[i + 1], list[i + 3], list[i + 5], list[i + 7]].map(round);
    const [minX, maxX, minY, maxY] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    ];
    result.push(minX, maxY, maxX, maxY, minX, minY, maxX, minY);
  }
  return result;
}

function strokeWidthOf(item: PdfJsAnnotation, extras: PdfAnnotationExtras | undefined): number {
  if (extras?.borderWidth !== undefined) return extras.borderWidth;
  const style = item.borderStyle;
  // pdf.js reports width 0 both for "no /BS" (PDF default 1) and an explicit 0.
  return style && style.width > 0 ? style.rawWidth : 1;
}

function dashOf(item: PdfJsAnnotation): number[] {
  const style = item.borderStyle;
  return style?.style === DASHED_BORDER_STYLE ? style.dashArray : [];
}

function dateOf(primary: string | null, fallback: string | null): string {
  return parsePdfDate(primary) ?? parsePdfDate(fallback) ?? "";
}

function fillOf(extras: PdfAnnotationExtras | undefined): HexColor | null {
  return extras?.interiorColor ?? null;
}

function lineEnding(value: string | undefined): LineEnding {
  return LINE_ENDINGS.find((ending) => ending === value) ?? "None";
}

function noteIcon(item: PdfJsAnnotation, extras: PdfAnnotationExtras | undefined): NoteIcon {
  const icon = extras?.icon ?? item.name;
  return NOTE_ICONS.find((candidate) => candidate === icon) ?? "Note";
}

function freeTextFields(item: PdfJsAnnotation, extras: PdfAnnotationExtras | undefined) {
  const appearance = parseDefaultAppearance(extras?.defaultAppearance);
  const style = parseDefaultStyle(extras?.defaultStyle);
  const data = item.defaultAppearanceData;
  const face = fontFaceFromName(data?.fontName || appearance.fontName || "Helvetica");
  const size =
    data && data.fontSize > 0 ? data.fontSize : (style.size ?? appearance.fontSize ?? 12);
  const font: FontStyle = {
    family: style.family ?? face.family,
    size,
    bold: style.bold ?? face.bold,
    italic: style.italic ?? face.italic,
  };
  const textColor = data?.fontColor ?? style.color ?? appearance.textColor ?? "#000000";
  const borderWidth =
    extras?.borderWidth ??
    (item.borderStyle && item.borderStyle.width > 0 ? item.borderStyle.rawWidth : 0);
  return {
    type: "freetext" as const,
    text: item.contents,
    font,
    textColor,
    align: ALIGNMENTS[extras?.align ?? -1] ?? style.align ?? "left",
    // Acrobat stores the free text background in /C; PDF 2.0 adds /IC.
    fillColor: extras?.interiorColor ?? item.color,
    borderWidth,
    color: appearance.strokeColor ?? textColor,
    contents: "",
  };
}

/** A callout's box and leader line (`/IT /FreeTextCallout` with `/CL`, AP2.6), or nothing. */
function calloutFields(rect: PdfRect, extras: PdfAnnotationExtras | undefined) {
  const cl = extras?.callout;
  if (extras?.pdfExtras?.IT !== "FreeTextCallout" || (cl?.length !== 4 && cl?.length !== 6))
    return {};
  const rd = extras.pdfExtras.RD?.length === 4 ? extras.pdfExtras.RD : [0, 0, 0, 0];
  const [l, t, r, b] = rd;
  const points = toPoints(cl);
  const [tip, knee, end] = points.length === 3 ? points : [points[0], undefined, points[1]];
  const inner: PdfRect = [rect[0] + l, rect[1] + b, rect[2] - r, rect[3] - t];
  return {
    // This viewer writes an empty /IC for a callout without fill; /C is then its line colour.
    ...(extras.interiorColor === null ? { fillColor: null } : {}),
    // An /RD larger than /Rect would invert the box; fall back to /Rect like the XFDF reader.
    rect: inner[0] <= inner[2] && inner[1] <= inner[3] ? inner : rect,
    callout: { tip, ...(knee ? { knee } : {}), end, lineEnd: lineEnding(extras.lineEnd), rd },
  };
}

function typeFields(
  item: PdfJsAnnotation,
  rect: PdfRect,
  extras: PdfAnnotationExtras | undefined,
): Record<string, unknown> | null {
  const strokeWidth = strokeWidthOf(item, extras);
  switch (item.subtype) {
    case "Highlight":
    case "Underline":
    case "StrikeOut":
    case "Squiggly": {
      const quads = item.quadPoints && item.quadPoints.length >= 8 ? item.quadPoints : null;
      const [x1, y1, x2, y2] = rect;
      return {
        type: MARKUP_TYPES[item.subtype],
        quadPoints: normalizeQuadPoints(quads ?? [x1, y2, x2, y2, x1, y1, x2, y1]),
        ...(item.overlaidText ? { text: item.overlaidText } : {}),
      };
    }
    case "Ink": {
      const strokes = item.inkLists.map(toPoints).filter((stroke) => stroke.length > 0);
      return strokes.length > 0 ? { type: "ink", strokes, strokeWidth } : null;
    }
    case "Line": {
      const coords = item.lineCoordinates;
      if (!coords || coords.length !== 4) return null;
      const [start, end] = toPoints(coords);
      return {
        type: "line",
        start,
        end,
        strokeWidth,
        lineStart: lineEnding(item.lineEndings[0]),
        lineEnd: lineEnding(item.lineEndings[1]),
        dash: dashOf(item),
        fillColor: fillOf(extras),
      };
    }
    case "Square":
    case "Circle":
      return {
        type: item.subtype === "Square" ? "square" : "circle",
        strokeWidth,
        fillColor: fillOf(extras),
        dash: dashOf(item),
      };
    case "Polygon":
    case "PolyLine": {
      const vertices = toPoints(item.vertices ?? []);
      if (vertices.length < 2) return null;
      return {
        type: item.subtype === "Polygon" ? "polygon" : "polyline",
        vertices,
        strokeWidth,
        fillColor: fillOf(extras),
        dash: dashOf(item),
      };
    }
    case "FreeText":
      return { ...freeTextFields(item, extras), ...calloutFields(rect, extras) };
    case "Text":
      return { type: "note", icon: noteIcon(item, extras) };
    case "Caret":
      return {
        type: "caret",
        symbol: extras?.symbol === "P" ? "P" : "None",
        rd: extras?.pdfExtras?.RD?.length === 4 ? extras.pdfExtras.RD : [0, 0, 0, 0],
      };
    case "Stamp":
      return extras?.stamp ? { type: "stamp", ...extras.stamp } : null;
    default:
      return null;
  }
}

/**
 * pdf.js recomputes the rect of markups without appearance stream (squiggly ends
 * up smaller than its quads), so the quads' bounds are merged in.
 */
function unionRect(rect: PdfRect, quadPoints: readonly number[]): PdfRect {
  const xs = quadPoints.filter((_, index) => index % 2 === 0);
  const ys = quadPoints.filter((_, index) => index % 2 === 1);
  return [
    Math.min(rect[0], ...xs),
    Math.min(rect[1], ...ys),
    Math.max(rect[2], ...xs),
    Math.max(rect[3], ...ys),
  ];
}

function defaultColor(subtype: string): HexColor {
  return subtype === "Highlight" ? "#FFFF00" : "#000000";
}

function toAnnotation(
  item: PdfJsAnnotation,
  id: string,
  pageId: string,
  extras: PdfAnnotationExtras | undefined,
): Annotation | null {
  if (!item.rect) return null;
  const fields = typeFields(item, item.rect, extras);
  if (!fields) return null;
  const rect = Array.isArray(fields.quadPoints)
    ? unionRect(item.rect, fields.quadPoints)
    : item.rect;
  const createdAt = dateOf(item.creationDate, item.modificationDate);
  const annotation = {
    id,
    pageId,
    rect,
    color: item.color ?? defaultColor(item.subtype),
    opacity: item.opacity ?? extras?.opacity ?? 1,
    author: item.title,
    ...(extras?.authorId ? { authorId: extras.authorId } : {}),
    subject: extras?.subject ?? "",
    contents: item.contents,
    createdAt,
    modifiedAt: parsePdfDate(item.modificationDate) ?? createdAt,
    status: "none" as ReviewStatus,
    replies: [] as Reply[],
    locked: (item.annotationFlags & LOCKED_FLAG) !== 0,
    sourceId: item.id,
    ...pdfExtrasOf(extras?.pdfExtras, fields),
    ...fields,
  };
  // typeFields returns exactly the properties of the annotation type it names.
  return annotation as unknown as Annotation;
}

/** Pass-through entries minus `/IT` and `/RD`, which callouts and carets consume (AP2.6, AP3.6). */
function pdfExtrasOf(
  pdfExtras: PdfExtras | undefined,
  fields: Record<string, unknown>,
): { pdfExtras?: PdfExtras } {
  if (!pdfExtras) return {};
  if (fields.type !== "caret" && !fields.callout) return { pdfExtras };
  const rest = { ...pdfExtras };
  delete rest.IT;
  delete rest.RD;
  return Object.keys(rest).length > 0 ? { pdfExtras: rest } : {};
}

const FIELD_TYPES: Record<string, FieldType> = { Tx: "text", Sig: "signature" };

function widgetType(item: PdfJsAnnotation): FieldType | null {
  if (item.fieldType === "Btn") {
    if (item.checkBox) return "checkbox";
    if (item.radioButton) return "radio";
    return null;
  }
  if (item.fieldType === "Ch") return item.combo ? "combobox" : "listbox";
  return FIELD_TYPES[item.fieldType ?? ""] ?? null;
}

function toWidget(
  item: PdfJsAnnotation,
  pageId: string,
  extras: PdfAnnotationExtras | undefined,
): FormWidget | null {
  const field = widgetType(item);
  if (!field || !item.rect || !item.fieldName || item.hidden) return null;
  const fontSize = item.defaultAppearanceData?.fontSize ?? 0;
  // FD3: only a text field this viewer marked is a label; other read-only text fields stay text.
  const label = field === "text" && extras?.label !== undefined;
  const type = label ? "label" : field;
  const link = extras?.label;
  return {
    ...(label && {
      text: typeof item.fieldValue === "string" ? item.fieldValue : "",
      ...(typeof link === "string" && { captionOf: `${pageId}:${link}` }),
    }),
    id: `${pageId}:${item.id}`,
    pageId,
    rect: item.rect,
    name: item.fieldName,
    type,
    options: item.options.map((option) => option.exportValue),
    exportValue: (type === "radio" ? item.buttonValue : item.exportValue) ?? "",
    multiSelect: item.multiSelect,
    multiline: item.multiLine,
    editable: type === "combobox" && (item.fieldFlags & COMBO_EDIT_FLAG) !== 0,
    required: item.required,
    readOnly: item.readOnly,
    maxLength: item.maxLen > 0 ? item.maxLen : null,
    fontSize: fontSize > 0 ? fontSize : 12,
    textColor: item.defaultAppearanceData?.fontColor ?? "#000000",
    backgroundColor: item.backgroundColor,
    borderColor: item.borderColor,
    tooltip: item.alternativeText,
    sourceId: item.id,
  };
}

function widgetValue(item: PdfJsAnnotation, widget: FormWidget): FieldValue | null {
  const value = item.fieldValue;
  const first = Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
  switch (widget.type) {
    case "checkbox":
      return first !== "Off" && first !== "" && first === widget.exportValue;
    case "radio":
      return first === "Off" ? "" : first;
    case "listbox":
      return Array.isArray(value) ? value : value ? [value] : [];
    case "signature":
      return null;
    default:
      return first;
  }
}

function mergeValue(formValues: Record<string, FieldValue>, name: string, value: FieldValue): void {
  const existing = formValues[name];
  // Several checkbox widgets can share a name; the field is on if any of them is.
  if (existing === undefined || (existing === false && value === true)) formValues[name] = value;
}

interface ThreadItem {
  item: PdfJsAnnotation;
  parentId: string;
}

function isThreadItem(item: PdfJsAnnotation): boolean {
  return item.subtype === "Text" && item.inReplyTo !== null && item.replyType !== "Group";
}

/** Follows reply chains to the annotation that started the thread. */
function findRoot(
  id: string,
  annotations: Map<string, Annotation>,
  threadParents: Map<string, string>,
): Annotation | undefined {
  const seen = new Set<string>();
  let current = id;
  while (!annotations.has(current)) {
    const parent = threadParents.get(current);
    if (parent === undefined || seen.has(current)) return undefined;
    seen.add(current);
    current = parent;
  }
  return annotations.get(current);
}

function reviewStatus(item: PdfJsAnnotation): ReviewStatus | null {
  if (item.stateModel !== "Review" || !item.state) return null;
  const status = item.state.toLowerCase();
  const allowed: readonly ReviewStatus[] = [
    "none",
    "accepted",
    "rejected",
    "cancelled",
    "completed",
  ];
  return allowed.find((candidate) => candidate === status) ?? null;
}

/**
 * Maps pdf.js annotation data of one page to model annotations and form widgets.
 *
 * Imported: text markup, ink, line, square, circle, polygon, polyline, free text,
 * sticky notes with their replies and review state, and text, checkbox, radio,
 * combo box, list box and signature widgets, and stamps this viewer wrote (valid
 * `/NdvStamp`). Everything else (other stamps, links, file attachments, push buttons,
 * unknown types) is left for pdf.js to render and is not listed in `importedIds`. Popups of imported annotations are listed so they
 * are stripped together with their parent.
 *
 * Coordinates stay in PDF user space; pdf.js reports them that way.
 *
 * @param items - Result of pdf.js `page.getAnnotations()`.
 * @param pageId - Model page id the objects belong to.
 * @param page - The model page. Annotations without `/NM` get the id
 *   `${source page index}:${pdf.js id}`, the same on every open of the file.
 * @param extras - Entries pdf.js does not report, from {@link readAnnotationExtras}.
 *   Without them `/NM`, `/Subj`, `/IC` and most `/CA` values are lost.
 * @returns Annotations, widgets, field values and the pdf.js ids that were imported.
 * @example
 * const extras = await readAnnotationExtras(bytes, password);
 * const result = importPageAnnotations(await page.getAnnotations(), pageRef.id, pageRef, extras);
 */
export function importPageAnnotations(
  items: unknown[],
  pageId: string,
  page: PageRef,
  extras?: ReadonlyMap<string, PdfAnnotationExtras>,
): PageImport {
  const parsed = items
    .map(toPdfJsAnnotation)
    .filter((item): item is PdfJsAnnotation => item !== null);
  const annotations = new Map<string, Annotation>();
  const usedIds = new Set<string>();
  const widgets: FormWidget[] = [];
  const formValues: Record<string, FieldValue> = {};
  const importedIds: string[] = [];
  const unnamedIds: string[] = [];
  const thread: ThreadItem[] = [];
  const threadParents = new Map<string, string>();

  const modelId = (item: PdfJsAnnotation): string => {
    const name = extras?.get(item.id)?.name;
    const fallback = `${page.source.kind === "pdf" ? page.source.index : pageId}:${item.id}`;
    const id = name && !usedIds.has(name) ? name : fallback;
    usedIds.add(id);
    return id;
  };
  // Called only for produced objects: modelId also runs for items toAnnotation rejects.
  const noteUnnamed = (item: PdfJsAnnotation, id: string) => {
    if (id !== extras?.get(item.id)?.name) unnamedIds.push(id);
  };
  const markImported = (item: PdfJsAnnotation) => {
    importedIds.push(item.id);
    if (item.popupRef) importedIds.push(item.popupRef);
  };

  // Replace marks (AP3.6): a caret and a strike-out grouped by /IRT + /RT /Group, either way round.
  const byPdfId = new Map(parsed.map((item) => [item.id, item]));
  const groupChild = new Map<string, PdfJsAnnotation>();
  for (const item of parsed) {
    const parent = item.replyType === "Group" ? byPdfId.get(item.inReplyTo ?? "") : undefined;
    if (parent && [item.subtype, parent.subtype].sort().join() === "Caret,StrikeOut")
      groupChild.set(parent.id, item);
  }
  /** One caret with `replaced`; its source is the /IRT parent, the child goes with it on export. */
  const importReplaceMark = (parent: PdfJsAnnotation, child: PdfJsAnnotation) => {
    // D-5: a member with foreign detail leaves both untouched in the PDF.
    if (extras?.get(parent.id)?.foreign || extras?.get(child.id)?.foreign) return;
    const [caret, strike] = parent.subtype === "Caret" ? [parent, child] : [child, parent];
    const quads = strike.rect && typeFields(strike, strike.rect, undefined)?.quadPoints;
    const annotation = toAnnotation(
      { ...caret, id: parent.id, contents: parent.contents },
      modelId(caret),
      pageId,
      extras?.get(caret.id),
    );
    if (annotation?.type !== "caret" || !Array.isArray(quads)) return;
    annotation.replaced = { quadPoints: quads as number[] };
    annotations.set(parent.id, annotation);
    // Replies to the other member belong to this mark too.
    threadParents.set(child.id, parent.id);
    noteUnnamed(caret, annotation.id);
    markImported(parent);
    markImported(child);
  };

  const burned = new Set<string>();
  for (const item of parsed) {
    if (extras?.get(item.id)?.burned) {
      burned.add(item.id);
      markImported(item);
      continue;
    }
    if (isThreadItem(item)) {
      thread.push({ item, parentId: item.inReplyTo as string });
      threadParents.set(item.id, item.inReplyTo as string);
      continue;
    }
    // Group members share their parent's comment and have no model equivalent.
    if (item.inReplyTo !== null && item.replyType === "Group") continue;
    const groupMember = groupChild.get(item.id);
    if (groupMember) {
      importReplaceMark(item, groupMember);
      continue;
    }
    if (item.subtype === "Widget") {
      const widget = toWidget(item, pageId, extras?.get(item.id));
      if (!widget) continue;
      widgets.push(widget);
      const value = widget.type === "label" ? null : widgetValue(item, widget);
      if (value !== null) mergeValue(formValues, widget.name, value);
      importedIds.push(item.id);
      continue;
    }
    const annotation = toAnnotation(item, modelId(item), pageId, extras?.get(item.id));
    if (!annotation) continue;
    annotations.set(item.id, annotation);
    noteUnnamed(item, annotation.id);
    markImported(item);
  }

  const latestState = new Map<Annotation, string>();
  for (const { item, parentId } of thread) {
    if (burned.has(parentId)) {
      markImported(item);
      continue;
    }
    const root = findRoot(parentId, annotations, threadParents);
    if (!root) continue;
    if (item.stateModel !== null) {
      // Other state models (e.g. "Marked") have no model equivalent; pdf.js keeps them.
      const status = reviewStatus(item);
      if (status === null) continue;
      const date = dateOf(item.modificationDate, item.creationDate);
      if (date >= (latestState.get(root) ?? "")) {
        root.status = status;
        latestState.set(root, date);
      }
    } else {
      const authorId = extras?.get(item.id)?.authorId;
      const id = modelId(item);
      noteUnnamed(item, id);
      root.replies.push({
        id,
        author: item.title,
        ...(authorId ? { authorId } : {}),
        contents: item.contents,
        createdAt: dateOf(item.creationDate, item.modificationDate),
      });
    }
    markImported(item);
  }

  return { annotations: [...annotations.values()], widgets, formValues, importedIds, unnamedIds };
}

function refKey(ref: PDFRef): string {
  return ref.generationNumber === 0
    ? `${ref.objectNumber}R`
    : `${ref.objectNumber}R${ref.generationNumber}`;
}

function textEntry(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  return undefined;
}

function numberEntry(value: PDFObject | undefined): number | undefined {
  return value instanceof PDFNumber ? value.asNumber() : undefined;
}

function colorEntry(dict: PDFDict): HexColor | null | undefined {
  const value = dict.lookup(PDFName.of("IC"));
  if (!(value instanceof PDFArray)) return undefined;
  const parts = value.asArray().map((part) => numberEntry(part) ?? 0);
  if (parts.length === 0) return null;
  if (parts.length === 1) return rgbToHex([parts[0], parts[0], parts[0]], 1);
  if (parts.length === 4) {
    const [c, m, y, k] = parts;
    return rgbToHex([(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)], 1);
  }
  return rgbToHex(parts, 1) ?? undefined;
}

function nameEntry(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : undefined;
}

function numberList(value: PDFObject | undefined): number[] | undefined {
  return value instanceof PDFArray ? value.asArray().map((n) => numberEntry(n) ?? 0) : undefined;
}

function borderWidthEntry(dict: PDFDict): number | undefined {
  const style = dict.lookup(PDFName.of("BS"));
  if (style instanceof PDFDict) {
    const width = numberEntry(style.lookup(PDFName.of("W")));
    if (width !== undefined) return width;
  }
  const border = dict.lookup(PDFName.of("Border"));
  return border instanceof PDFArray && border.size() >= 3
    ? numberEntry(border.lookup(2))
    : undefined;
}

function readExtras(dict: PDFDict): PdfAnnotationExtras {
  const icon = dict.lookup(PDFName.of("Name"));
  const subtypeEntry = dict.lookup(PDFName.of("Subtype"));
  const extras: PdfAnnotationExtras = {
    name: textEntry(dict, "NM"),
    subject: textEntry(dict, "Subj"),
    interiorColor: colorEntry(dict),
    opacity: numberEntry(dict.lookup(PDFName.of("CA"))),
    icon: icon instanceof PDFName ? icon.decodeText() : undefined,
    align: numberEntry(dict.lookup(PDFName.of("Q"))),
    defaultStyle: textEntry(dict, "DS"),
    defaultAppearance: textEntry(dict, "DA"),
    borderWidth: borderWidthEntry(dict),
    authorId: textEntry(dict, "NdvAuthorId"),
    stamp: stampEntry(dict),
    subtype: subtypeEntry instanceof PDFName ? subtypeEntry.decodeText() : undefined,
    callout: numberList(dict.lookup(PDFName.of("CL"))),
    lineEnd: nameEntry(dict, "LE"),
    symbol: nameEntry(dict, "Sy"),
    pdfExtras: passThrough(dict),
    foreign: hasForeignDetail(dict) || undefined,
    label: labelEntry(dict),
  };
  for (const key of Object.keys(extras) as (keyof PdfAnnotationExtras)[]) {
    if (extras[key] === undefined) delete extras[key];
  }
  return extras;
}

/** `/NdvLabel` (FD3/FD4): a reference names the captioned box widget, any other value a plain label. */
function labelEntry(dict: PDFDict): PdfAnnotationExtras["label"] {
  const value = dict.get(PDFName.of("NdvLabel"));
  if (value instanceof PDFRef) return refKey(value);
  return value === undefined ? undefined : true;
}

/**
 * The ids in the catalog's private `/NdvBurned` array (untrusted): at most 1 000 strings of at
 * most 64 characters, anything else is ignored.
 */
function burnedIds(document: PDFDocument): Set<string> {
  const value = document.catalog.lookup(PDFName.of("NdvBurned"));
  const ids = new Set<string>();
  if (!(value instanceof PDFArray)) return ids;
  for (const item of value.asArray().slice(0, 1000)) {
    const entry = document.context.lookup(item);
    const id =
      entry instanceof PDFString || entry instanceof PDFHexString ? entry.decodeText() : undefined;
    if (id && id.length <= 64) ids.add(id);
  }
  return ids;
}

/** Largest `/NdvStamp` string read; a bigger one leaves the stamp to pdf.js. */
const MAX_STAMP_PAYLOAD = 1024 * 1024;

/** The validated `/NdvStamp` payload (untrusted PDF content), or undefined. */
function stampEntry(dict: PDFDict): PdfAnnotationExtras["stamp"] {
  const value = dict.lookup(PDFName.of("NdvStamp"));
  if (!(value instanceof PDFString || value instanceof PDFHexString)) return undefined;
  // Decoded here: pdf-lib's decodeText spreads every character into one call and overflows the stack.
  const bytes = value.asBytes();
  if (bytes.length > 2 * MAX_STAMP_PAYLOAD + 2) return undefined;
  const utf16 = bytes[0] === 0xfe && bytes[1] === 0xff;
  let payload: unknown;
  try {
    const raw = new TextDecoder(utf16 ? "utf-16be" : "latin1").decode(
      bytes.subarray(utf16 ? 2 : 0),
    );
    payload = raw.length > MAX_STAMP_PAYLOAD ? null : JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof payload !== "object" || payload === null) return undefined;
  const { v, appearance, isSignature, rotation, signingLine } = payload as Record<string, unknown>;
  return v === 1 &&
    isStampAppearance(appearance) &&
    typeof isSignature === "boolean" &&
    typeof rotation === "number" &&
    Number.isFinite(rotation)
    ? {
        appearance: appearance as StampAnnotation["appearance"],
        isSignature,
        rotation,
        // An invalid line is dropped; the stamp is kept (SL5).
        ...(isSigningLine(signingLine) && { signingLine: signingLine as string }),
      }
    : undefined;
}

function passThrough(dict: PDFDict): PdfExtras | undefined {
  const intent = dict.lookup(PDFName.of("IT"));
  const differences = dict.lookup(PDFName.of("RD"));
  const extras: PdfExtras = {
    RC: textEntry(dict, "RC"),
    IT: intent instanceof PDFName ? intent.decodeText() : undefined,
    RD:
      differences instanceof PDFArray
        ? differences.asArray().map((n) => numberEntry(n) ?? 0)
        : undefined,
  };
  for (const key of Object.keys(extras) as (keyof PdfExtras)[]) {
    if (extras[key] === undefined) delete extras[key];
  }
  return Object.keys(extras).length > 0 ? extras : undefined;
}

/**
 * Entries the writer emits (`annotationWriter.ts`, `appearance/*`) or passes through (`/RC /IT /RD`),
 * plus the popup and thread links it rebuilds (D-5).
 * shortcut: one allowlist for all subtypes, not one per subtype; split it if a subtype-specific key misleads.
 */
const REPRODUCIBLE_KEYS = new Set([
  ...["Type", "Subtype", "Rect", "P", "NM", "T", "NdvAuthorId", "Contents", "CreationDate", "M"],
  ...["CA", "AP", "Subj", "F", "C", "BS", "Border", "IC", "InkList", "L", "LE", "Name", "Open"],
  ...["DA", "DS", "Q", "QuadPoints", "Vertices", "Popup", "IRT", "RT", "StateModel", "State"],
  ...["RC", "IT", "RD", "StructParent", "NdvStamp", "CL", "Sy"],
]);

/** Border styles the writer draws: solid and dashed (`/BS /S`). */
const REPRODUCIBLE_BORDER_STYLES = new Set(["S", "D"]);

/**
 * Whether the annotation's own appearance shows something the writer would not reproduce (D-5).
 * Without an `/AP /N` nothing is lost by rewriting it, so it is never foreign.
 */
function hasForeignDetail(dict: PDFDict): boolean {
  const appearance = dict.lookup(PDFName.of("AP"));
  if (!(appearance instanceof PDFDict) || !appearance.has(PDFName.of("N"))) return false;
  if (dict.keys().some((key) => !REPRODUCIBLE_KEYS.has(key.decodeText()))) return true;
  const color = dict.lookup(PDFName.of("C"));
  if (color instanceof PDFArray && color.size() === 0) return true;
  const border = dict.lookup(PDFName.of("BS"));
  const style = border instanceof PDFDict ? border.lookup(PDFName.of("S")) : undefined;
  return style instanceof PDFName && !REPRODUCIBLE_BORDER_STYLES.has(style.decodeText());
}

/**
 * Reads annotation entries that pdf.js `getAnnotations()` does not report.
 *
 * @param bytes - PDF file contents.
 * @param password - Password of an encrypted PDF.
 * @returns Extras by pdf.js id (`"12R"`) for every indirect annotation on every page, whether
 * pdf-lib found the file encrypted, and the burned ids of `/NdvBurned` (LC9).
 * @throws When pdf-lib cannot parse the file or the password is wrong.
 */
export async function readAnnotationExtras(
  bytes: Uint8Array,
  password?: string,
): Promise<Map<string, PdfAnnotationExtras> & { encrypted: boolean; burned: Set<string> }> {
  // "" opens files encrypted with an owner password only (D-3); it is ignored for unencrypted files.
  const document = await PDFDocument.load(bytes, {
    password: password ?? "",
    updateMetadata: false,
  });
  const result = new Map<string, PdfAnnotationExtras>();
  const burned = burnedIds(document);
  for (const page of document.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (const entry of annots.asArray()) {
      if (!(entry instanceof PDFRef)) continue;
      const dict = document.context.lookup(entry);
      if (!(dict instanceof PDFDict)) continue;
      const extras = readExtras(dict);
      if (extras.name !== undefined && burned.has(extras.name)) extras.burned = true;
      result.set(refKey(entry), extras);
    }
  }
  // pdf-lib clears `isEncrypted` once it decrypted the file.
  return Object.assign(result, {
    encrypted: document.isEncrypted || document.context.isDecrypted,
    burned,
  });
}
