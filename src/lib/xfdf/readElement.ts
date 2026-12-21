import { createId } from "../model/id";
import { parsePdfDate } from "../model/pdfDate";
import type {
  Annotation,
  AnnotationType,
  FreeTextAnnotation,
  HexColor,
  LineEnding,
  NoteIcon,
  PdfRect,
  Point,
  Reply,
  ReviewStatus,
  StampAnnotation,
  StampAppearance,
} from "../model/types";
import {
  applyAnnotationOverrides,
  applyReplyOverrides,
  isStampAppearance,
  NDV_DATA_KEY,
} from "./ndvData";
import {
  boundingRect,
  fontFaceFromName,
  normalizeHexColor,
  parseAlign,
  parseDefaultAppearance,
  parseDefaultStyle,
  parseNumberList,
  parsePointList,
  toRect,
} from "./values";
import type { XmlElement } from "./xml";

/** Receives a human-readable message for every recoverable problem. */
export type WarningSink = (message: string) => void;

/** XFDF element names mapped to model annotation types. */
export const ELEMENT_TYPES: Readonly<Record<string, AnnotationType>> = {
  highlight: "highlight",
  underline: "underline",
  strikeout: "strikeout",
  squiggly: "squiggly",
  ink: "ink",
  line: "line",
  square: "square",
  circle: "circle",
  polygon: "polygon",
  polyline: "polyline",
  freetext: "freetext",
  text: "note",
  stamp: "stamp",
  caret: "caret",
};

/** Key stored XFDF uses in `trn-custom-data` for the text under a text markup. */
export const PREVIEW_KEY = "trn-annot-preview";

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

const REVIEW_STATES: Readonly<Record<string, ReviewStatus>> = {
  none: "none",
  accepted: "accepted",
  rejected: "rejected",
  cancelled: "cancelled",
  completed: "completed",
};

/** Standard stamp names from the PDF specification, in their `/Name` spelling. */
export const STANDARD_STAMP_ICONS: readonly string[] = [
  "Approved",
  "Experimental",
  "NotApproved",
  "AsIs",
  "Expired",
  "NotForPublicRelease",
  "Confidential",
  "Final",
  "Sold",
  "Departmental",
  "ForComment",
  "TopSecret",
  "Draft",
  "ForPublicRelease",
];

const NEGATIVE_STAMPS =
  /^(NotApproved|Rejected|Void|Expired|Confidential|TopSecret|NotForPublicRelease)$/;
const POSITIVE_STAMPS = /^(Approved|Accepted|Completed|Final)$/;

/**
 * Converts a stamp icon name to the label and colour shown on the stamp.
 *
 * The `SB…` (standard business) and `SH…` (sign here) prefixes are dropped.
 *
 * @param icon - Icon name such as `NotApproved` or `SBDraft`.
 * @returns Upper-case label (`NOT APPROVED`) and a colour matching its meaning.
 */
export function stampFromIcon(icon: string): { label: string; color: HexColor } {
  const name = icon.replace(/^S[BH](?=[A-Z])/, "");
  const label = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toUpperCase();
  const color = NEGATIVE_STAMPS.test(name)
    ? "#D0021B"
    : POSITIVE_STAMPS.test(name)
      ? "#2E7D32"
      : "#1F4E9E";
  return { label, color };
}

/**
 * Converts a stamp label back to a standard icon name.
 *
 * @param label - Label such as `NOT APPROVED`.
 * @returns The PDF icon name (`NotApproved`), or `null` when the label is not standard.
 */
export function iconFromStampLabel(label: string): string | null {
  const key = label.replace(/\s+/g, "").toLowerCase();
  return STANDARD_STAMP_ICONS.find((icon) => icon.toLowerCase() === key) ?? null;
}

/**
 * Finds the first child element with the given local name.
 *
 * @param element - Parent element.
 * @param name - Local name, case-sensitive.
 * @returns The child, or `null`.
 */
export function childElement(element: XmlElement, name: string): XmlElement | null {
  for (const child of Array.from(element.children)) {
    if (child.localName === name) return child;
  }
  return null;
}

/**
 * Reads the JSON object stored in `<trn-custom-data bytes="…">`.
 *
 * @param element - Annotation element.
 * @returns The parsed object; empty when absent or not a JSON object.
 */
export function readCustomData(element: XmlElement): Record<string, unknown> {
  const bytes = childElement(element, "trn-custom-data")?.getAttribute("bytes");
  if (!bytes) return {};
  try {
    const value: unknown = JSON.parse(bytes);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function readNumber(element: XmlElement, name: string, fallback: number): number {
  const raw = element.getAttribute(name);
  const value = raw === null || raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function readChildText(element: XmlElement, name: string): string | null {
  return childElement(element, name)?.textContent ?? null;
}

/** Reads a property that XFDF writers put either in an attribute or a child element. */
function readAttributeOrChild(element: XmlElement, name: string): string | null {
  return element.getAttribute(name) ?? readChildText(element, name);
}

function readFlags(element: XmlElement): string[] {
  return (element.getAttribute("flags") ?? "").split(",").map((flag) => flag.trim().toLowerCase());
}

function readDash(element: XmlElement): number[] {
  if (element.getAttribute("style") === "solid") return [];
  return parseNumberList(element.getAttribute("dashes"));
}

function readLineEnding(element: XmlElement, name: string): LineEnding {
  const value = element.getAttribute(name);
  return LINE_ENDINGS.find((ending) => ending === value) ?? "None";
}

function readPoint(element: XmlElement, name: string): Point | null {
  const points = parsePointList(element.getAttribute(name));
  return points.length === 1 ? points[0] : null;
}

function readGeometry(element: XmlElement, type: AnnotationType): Point[] {
  switch (type) {
    case "ink":
      return readStrokes(element).flat();
    case "line":
      return [readPoint(element, "start"), readPoint(element, "end")].filter(
        (p): p is Point => p !== null,
      );
    case "polygon":
    case "polyline":
      return parsePointList(readAttributeOrChild(element, "vertices"));
    default:
      return parsePointList(element.getAttribute("coords"));
  }
}

function readStrokes(element: XmlElement): Point[][] {
  const inklist = childElement(element, "inklist");
  if (!inklist) return [];
  return Array.from(inklist.children)
    .filter((child) => child.localName === "gesture")
    .map((gesture) => parsePointList(gesture.textContent))
    .filter((stroke) => stroke.length > 0);
}

function quadFromRect(rect: PdfRect): number[] {
  const [x1, y1, x2, y2] = rect;
  return [x1, y2, x2, y2, x1, y1, x2, y1];
}

function readNoteIcon(element: XmlElement): NoteIcon {
  const icon = element.getAttribute("icon");
  return NOTE_ICONS.find((candidate) => candidate === icon) ?? "Note";
}

/** Clockwise model rotation from the counter-clockwise XFDF/PDF `rotation`. */
function readRotation(element: XmlElement): number {
  const rotation = readNumber(element, "rotation", 0);
  return rotation === 0 ? 0 : (((360 - rotation) % 360) + 360) % 360;
}

function hasStampSource(element: XmlElement): boolean {
  return Boolean(
    readChildText(element, "imagedata")?.trim().startsWith("data:image/") ||
    element.getAttribute("icon"),
  );
}

/** The stamp's appearance, or null for an image that is not a PNG/JPEG base64 data URL. */
function readStampAppearance(element: XmlElement, color: HexColor | null): StampAppearance | null {
  const imageData = readChildText(element, "imagedata")?.trim();
  if (imageData?.startsWith("data:image/")) {
    const image = { kind: "image" as const, dataUrl: imageData };
    return isStampAppearance(image) ? image : null;
  }
  const icon = element.getAttribute("icon");
  if (icon) {
    const stamp = stampFromIcon(icon);
    return { kind: "text", label: stamp.label, color: color ?? stamp.color };
  }
  const label = element.getAttribute("subject") || "STAMP";
  return { kind: "text", label: label.toUpperCase(), color: color ?? "#1F4E9E" };
}

/** `fringe` (`/RD`) as left, top, right, bottom; zeros when absent or malformed. */
function readFringe(element: XmlElement): number[] {
  const fringe = parseNumberList(element.getAttribute("fringe"));
  return fringe.length === 4 ? fringe : [0, 0, 0, 0];
}

/** A callout's leader line and text box (`intent="FreeTextCallout"`, AP2.5), or null for a plain text box. */
function readCallout(
  element: XmlElement,
  rect: PdfRect,
): Pick<FreeTextAnnotation, "rect" | "callout"> | null {
  const points = parsePointList(element.getAttribute("callout"));
  if (
    element.getAttribute("intent") !== "FreeTextCallout" ||
    (points.length !== 2 && points.length !== 3)
  )
    return null;
  const rd = readFringe(element);
  const [l, t, r, b] = rd;
  const box = toRect([rect[0] + l, rect[1] + b, rect[2] - r, rect[3] - t]) ?? rect;
  const [tip, knee, end] = points.length === 3 ? points : [points[0], undefined, points[1]];
  return {
    rect: box,
    callout: { tip, ...(knee ? { knee } : {}), end, lineEnd: readLineEnding(element, "head"), rd },
  };
}

function readFreeText(
  element: XmlElement,
): Pick<FreeTextAnnotation, "text" | "font" | "textColor" | "align" | "fillColor" | "borderWidth"> {
  const appearance = parseDefaultAppearance(readAttributeOrChild(element, "defaultappearance"));
  const style = parseDefaultStyle(readAttributeOrChild(element, "defaultstyle"));
  const face = fontFaceFromName(appearance.fontName ?? "Helvetica");
  const fontSize = readNumber(element, "FontSize", style.size ?? appearance.fontSize ?? 12);
  return {
    text: readContents(element),
    font: {
      family: style.family ?? face.family,
      size: fontSize > 0 ? fontSize : 12,
      bold: style.bold ?? face.bold,
      italic: style.italic ?? face.italic,
    },
    textColor:
      normalizeHexColor(element.getAttribute("TextColor")) ??
      style.color ??
      appearance.textColor ??
      "#000000",
    align: style.align ?? parseAlign(element.getAttribute("justification")) ?? "left",
    fillColor: normalizeHexColor(element.getAttribute("interior-color")),
    borderWidth: readNumber(element, "width", 0),
  };
}

function readContents(element: XmlElement): string {
  return readChildText(element, "contents") ?? element.getAttribute("contents") ?? "";
}

function readTypeFields(
  element: XmlElement,
  type: AnnotationType,
  color: HexColor | null,
  rect: PdfRect,
): Record<string, unknown> | null {
  const strokeWidth = readNumber(element, "width", 1);
  const fillColor = normalizeHexColor(element.getAttribute("interior-color"));
  const dash = readDash(element);
  switch (type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "squiggly": {
      const coords = parseNumberList(element.getAttribute("coords"));
      const preview = readCustomData(element)[PREVIEW_KEY];
      return {
        quadPoints: coords.length > 0 && coords.length % 8 === 0 ? coords : quadFromRect(rect),
        ...(typeof preview === "string" ? { text: preview } : {}),
      };
    }
    case "ink":
      return { strokes: readStrokes(element), strokeWidth };
    case "line": {
      const start = readPoint(element, "start");
      const end = readPoint(element, "end");
      if (!start || !end) return null;
      return {
        start,
        end,
        strokeWidth,
        lineStart: readLineEnding(element, "head"),
        lineEnd: readLineEnding(element, "tail"),
        dash,
        fillColor,
      };
    }
    case "square":
    case "circle":
      return { strokeWidth, fillColor, dash };
    case "polygon":
    case "polyline":
      return {
        vertices: parsePointList(readAttributeOrChild(element, "vertices")),
        strokeWidth,
        fillColor,
        dash,
      };
    case "freetext":
      return { ...readFreeText(element), ...readCallout(element, rect) };
    case "note":
      return { icon: readNoteIcon(element) };
    case "caret":
      return {
        symbol: element.getAttribute("symbol") === "P" ? "P" : "None",
        rd: readFringe(element),
      };
    case "stamp": {
      const appearance = readStampAppearance(element, color);
      if (!appearance) return null;
      const fields: Pick<StampAnnotation, "appearance" | "isSignature" | "rotation"> = {
        appearance,
        isSignature: element.getAttribute("subject") === "Signature",
        rotation: readRotation(element),
      };
      return fields;
    }
  }
}

function defaultColor(type: AnnotationType): HexColor {
  return type === "highlight" ? "#FFFF00" : "#000000";
}

/**
 * Reads an annotation element using only standard XFDF attributes, ignoring any
 * `ndv-data` overrides. Review status and replies are left empty.
 *
 * @param element - Annotation element such as `<square>`.
 * @param pageId - Model page the annotation belongs to.
 * @param warn - Receives a message when the element cannot be read.
 * @returns The annotation, or `null` when the element is unsupported or lacks required geometry.
 */
export function readBaseAnnotation(
  element: XmlElement,
  pageId: string,
  warn: WarningSink,
): Annotation | null {
  const type = ELEMENT_TYPES[element.localName];
  const name = element.getAttribute("name") ?? "";
  if (!type) {
    warn(`Skipped unsupported annotation type "${element.localName}" (${name}).`);
    return null;
  }
  const rect =
    toRect(parseNumberList(element.getAttribute("rect"))) ??
    boundingRect(readGeometry(element, type));
  if (!rect) {
    warn(`Skipped ${element.localName} annotation "${name}" without a valid rect.`);
    return null;
  }
  const color = normalizeHexColor(element.getAttribute("color"));
  const typeFields = readTypeFields(element, type, color, rect);
  if (!typeFields) {
    const badImage =
      type === "stamp" && readChildText(element, "imagedata")?.trim().startsWith("data:image/");
    warn(
      badImage
        ? `Skipped stamp "${name}": its image is not a PNG or JPEG data URL.`
        : `Skipped ${element.localName} annotation "${name}" with missing or invalid geometry.`,
    );
    return null;
  }
  const createdAt =
    parsePdfDate(element.getAttribute("creationdate")) ??
    parsePdfDate(element.getAttribute("date")) ??
    "";
  const opacity = readNumber(element, "opacity", 1);
  const annotation = {
    id: name || createId(),
    pageId,
    rect,
    color: color ?? defaultColor(type),
    opacity: opacity >= 0 && opacity <= 1 ? opacity : 1,
    author: element.getAttribute("title") ?? "",
    subject: element.getAttribute("subject") ?? "",
    contents: type === "freetext" ? "" : readContents(element),
    createdAt,
    modifiedAt: parsePdfDate(element.getAttribute("date")) ?? createdAt,
    status: "none" as const,
    replies: [],
    locked: readFlags(element).includes("locked"),
    type,
    ...typeFields,
  };
  // readTypeFields returns exactly the fields of `type`, so this is a valid member of the union.
  return annotation as unknown as Annotation;
}

/**
 * Reads an annotation element including its `ndv-data` overrides.
 *
 * @param element - Annotation element such as `<square>`.
 * @param pageId - Model page the annotation belongs to.
 * @param warn - Receives a message for unreadable elements and rejected overrides.
 * @returns The annotation, or `null` when it cannot be read.
 */
export function readAnnotationElement(
  element: XmlElement,
  pageId: string,
  warn: WarningSink,
): Annotation | null {
  const base = readBaseAnnotation(element, pageId, warn);
  if (!base) return null;
  const overrides = readNdvData(element, warn);
  const { result, rejected } = applyAnnotationOverrides(base, overrides);
  if (rejected.length > 0) {
    warn(`Ignored invalid ndv-data properties on "${base.id}": ${rejected.join(", ")}.`);
  }
  const overrideImage = (overrides as { appearance?: { kind?: unknown } } | null)?.appearance;
  if (base.type === "stamp" && rejected.includes("appearance") && overrideImage?.kind === "image") {
    warn(`Skipped stamp "${base.id}": its image is not a PNG or JPEG data URL.`);
    return null;
  }
  const keepsBaseAppearance =
    result.type === "stamp" && base.type === "stamp" && result.appearance === base.appearance;
  if (keepsBaseAppearance && !hasStampSource(element)) {
    warn(`Stamp "${base.id}" has no image or icon; shown as text stamp.`);
  }
  return result;
}

function readNdvData(element: XmlElement, warn: WarningSink): unknown {
  const raw = readCustomData(element)[NDV_DATA_KEY];
  if (typeof raw !== "string") return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    warn(`Ignored malformed ndv-data on "${element.getAttribute("name") ?? ""}".`);
    return undefined;
  }
}

/**
 * Reads a reply (`<text inreplyto="…">`) using only standard attributes.
 *
 * @param element - Reply element.
 * @returns The reply.
 */
export function readBaseReply(element: XmlElement): Reply {
  return {
    id: element.getAttribute("name") || createId(),
    author: element.getAttribute("title") ?? "",
    contents: readContents(element),
    createdAt:
      parsePdfDate(element.getAttribute("creationdate")) ??
      parsePdfDate(element.getAttribute("date")) ??
      "",
  };
}

/**
 * Reads a reply including its `ndv-data` overrides.
 *
 * @param element - Reply element.
 * @param warn - Receives a message for rejected overrides.
 * @returns The reply.
 */
export function readReplyElement(element: XmlElement, warn: WarningSink): Reply {
  const base = readBaseReply(element);
  const overrides = readNdvData(element, warn);
  if (overrides === undefined) return base;
  const { result, rejected } = applyReplyOverrides(base, overrides);
  if (rejected.length > 0) {
    warn(`Ignored invalid ndv-data properties on reply "${base.id}": ${rejected.join(", ")}.`);
  }
  return result;
}

/**
 * Reads the review state of a state annotation (`statemodel="Review"`).
 *
 * @param element - State annotation element.
 * @returns The state, or `null` for other state models and unknown states.
 */
export function readReviewState(element: XmlElement): ReviewStatus | null {
  if (element.getAttribute("statemodel")?.toLowerCase() !== "review") return null;
  return REVIEW_STATES[(element.getAttribute("state") ?? "").toLowerCase()] ?? null;
}
