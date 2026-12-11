import type { Annotation, AnnotationType, Reply } from "../model/types";

/**
 * Key inside `<trn-custom-data bytes="{…}">` that holds model properties the
 * standard XFDF attributes cannot express (or express only lossily).
 * Readers that do not know the key keep it, so the payload survives their round trip.
 */
export const NDV_DATA_KEY = "ndv-data";

type Guard = (value: unknown) => boolean;

const isString: Guard = (value) => typeof value === "string";
const isNumber: Guard = (value) => typeof value === "number" && Number.isFinite(value);
const isBoolean: Guard = (value) => typeof value === "boolean";
const isNullableString: Guard = (value) => value === null || typeof value === "string";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNumberArray: Guard = (value) => Array.isArray(value) && value.every(isNumber);
const isPoint: Guard = (value) => isRecord(value) && isNumber(value.x) && isNumber(value.y);
const isPointArray: Guard = (value) => Array.isArray(value) && value.every(isPoint);
const isStrokes: Guard = (value) => Array.isArray(value) && value.every(isPointArray);
/** Untrusted signing lines above this length are dropped (spec sign-record SL5). */
export const MAX_SIGNING_LINE = 300;
export const isSigningLine: Guard = (value) =>
  typeof value === "string" && value.length <= MAX_SIGNING_LINE;
const isRect: Guard = (value) => isNumberArray(value) && (value as number[]).length === 4;
const oneOf =
  (...allowed: string[]): Guard =>
  (value) =>
    typeof value === "string" && allowed.includes(value);

const isLineEnding = oneOf(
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
);
const isCallout: Guard = (value) =>
  isRecord(value) &&
  isPoint(value.tip) &&
  isPoint(value.end) &&
  (value.knee === undefined || isPoint(value.knee)) &&
  isLineEnding(value.lineEnd) &&
  isRect(value.rd);
const isNoteIcon = oneOf("Comment", "Note", "Help", "Insert", "Key", "NewParagraph", "Paragraph");
const isAlign = oneOf("left", "center", "right");
const isFont: Guard = (value) =>
  isRecord(value) &&
  oneOf("Helvetica", "Times", "Courier")(value.family) &&
  isNumber(value.size) &&
  isBoolean(value.bold) &&
  isBoolean(value.italic);

/**
 * Whether an untrusted value is a valid stamp appearance. Image data URLs must be PNG or JPEG
 * base64, so no SVG (scripts) or other URL scheme reaches an `<img>` or the PDF writer.
 *
 * @param value - Parsed, untrusted value (XFDF `ndv-data`, PDF `/NdvStamp`).
 * @returns True when the value can be used as `StampAnnotation.appearance`.
 */
export const isStampAppearance: Guard = (value) => {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case "text":
      return (
        isString(value.label) &&
        isString(value.color) &&
        (value.subLabel === undefined || isString(value.subLabel))
      );
    case "image":
      return (
        typeof value.dataUrl === "string" && /^data:image\/(png|jpeg);base64,/.test(value.dataUrl)
      );
    case "ink":
      return (
        isStrokes(value.strokes) &&
        isString(value.color) &&
        isNumber(value.strokeWidth) &&
        isNumber(value.aspectRatio)
      );
    default:
      return false;
  }
};

const COMMON_GUARDS: Record<string, Guard> = {
  id: isString,
  rect: isRect,
  color: isString,
  opacity: isNumber,
  author: isString,
  authorId: isString,
  subject: isString,
  contents: isString,
  createdAt: isString,
  modifiedAt: isString,
  locked: isBoolean,
  sourceId: isString,
};

const MARKUP_GUARDS = { quadPoints: isNumberArray, text: isString };
const SHAPE_GUARDS = { strokeWidth: isNumber, fillColor: isNullableString, dash: isNumberArray };

const TYPE_GUARDS: Record<AnnotationType, Record<string, Guard>> = {
  highlight: MARKUP_GUARDS,
  underline: MARKUP_GUARDS,
  strikeout: MARKUP_GUARDS,
  squiggly: MARKUP_GUARDS,
  ink: { strokes: isStrokes, strokeWidth: isNumber },
  line: {
    ...SHAPE_GUARDS,
    start: isPoint,
    end: isPoint,
    lineStart: isLineEnding,
    lineEnd: isLineEnding,
  },
  square: SHAPE_GUARDS,
  circle: SHAPE_GUARDS,
  polygon: { ...SHAPE_GUARDS, vertices: isPointArray },
  polyline: { ...SHAPE_GUARDS, vertices: isPointArray },
  freetext: {
    text: isString,
    font: isFont,
    textColor: isString,
    align: isAlign,
    fillColor: isNullableString,
    borderWidth: isNumber,
    callout: isCallout,
  },
  note: { icon: isNoteIcon },
  // `replaced` is written as the grouped strike-out element, never as an override.
  caret: { symbol: oneOf("None", "P"), rd: isRect },
  stamp: {
    appearance: isStampAppearance,
    isSignature: isBoolean,
    rotation: isNumber,
    signingLine: isSigningLine,
  },
};

const REPLY_GUARDS: Record<string, Guard> = {
  id: isString,
  author: isString,
  authorId: isString,
  contents: isString,
  createdAt: isString,
};

/** Properties serialized as separate XFDF elements or attributes, never as overrides. */
const STRUCTURAL_KEYS = new Set(["type", "pageId", "replies", "status"]);

function isDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => isDeepEqual(item, b[index]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => isDeepEqual(a[key], b[key]));
}

function diff(
  original: object,
  reparsed: object | null,
  isAllowed: (key: string) => boolean,
): Record<string, unknown> {
  const before = original as Record<string, unknown>;
  const after = (reparsed ?? {}) as Record<string, unknown>;
  const overrides: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(before)) {
    if (value === undefined || !isAllowed(key)) continue;
    if (!isDeepEqual(value, after[key])) overrides[key] = value;
  }
  return overrides;
}

/**
 * Lists the properties of `original` that reading its serialized XFDF element
 * would not reproduce.
 *
 * @param original - Annotation from the model.
 * @param reparsed - What the parser reads from the element without overrides,
 *   or `null` when it could not read it at all.
 * @returns Property overrides to store under {@link NDV_DATA_KEY}; empty when the
 *   standard attributes are lossless.
 */
export function diffAnnotation(
  original: Annotation,
  reparsed: Annotation | null,
): Record<string, unknown> {
  const guards = { ...COMMON_GUARDS, ...TYPE_GUARDS[original.type] };
  return diff(original, reparsed, (key) => !STRUCTURAL_KEYS.has(key) && key in guards);
}

/**
 * Lists the properties of a reply that its serialized element would not reproduce.
 *
 * @param original - Reply from the model.
 * @param reparsed - Reply read back from the element without overrides.
 * @returns Property overrides; empty when the standard attributes are lossless.
 */
export function diffReply(original: Reply, reparsed: Reply | null): Record<string, unknown> {
  return diff(original, reparsed, (key) => key in REPLY_GUARDS);
}

function applyOverrides<T extends object>(
  target: T,
  overrides: unknown,
  guards: Record<string, Guard>,
): { result: T; rejected: string[] } {
  if (!isRecord(overrides)) return { result: target, rejected: [] };
  const result = { ...target } as Record<string, unknown>;
  const rejected: string[] = [];
  for (const [key, value] of Object.entries(overrides)) {
    const guard = guards[key];
    if (guard?.(value)) result[key] = value;
    else rejected.push(key);
  }
  // Every accepted value passed the guard for its key, so the shape still matches T.
  return { result: result as T, rejected };
}

/**
 * Applies validated overrides from an `ndv-data` payload.
 *
 * Only properties that belong to the annotation's type and pass a type check are
 * applied; everything else is reported back so the caller can warn.
 *
 * @param annotation - Annotation read from the standard XFDF attributes.
 * @param overrides - Parsed `ndv-data` JSON value (untrusted).
 * @returns The annotation with overrides applied and the names of rejected keys.
 */
export function applyAnnotationOverrides(
  annotation: Annotation,
  overrides: unknown,
): { result: Annotation; rejected: string[] } {
  return applyOverrides(annotation, overrides, {
    ...COMMON_GUARDS,
    ...TYPE_GUARDS[annotation.type],
  });
}

/**
 * Applies validated overrides from an `ndv-data` payload to a reply.
 *
 * @param reply - Reply read from the standard XFDF attributes.
 * @param overrides - Parsed `ndv-data` JSON value (untrusted).
 * @returns The reply with overrides applied and the names of rejected keys.
 */
export function applyReplyOverrides(
  reply: Reply,
  overrides: unknown,
): { result: Reply; rejected: string[] } {
  return applyOverrides(reply, overrides, REPLY_GUARDS);
}
