/**
 * Seeded generators for property-based tests of the XFDF round trip. All data is
 * synthetic; the same seed always yields the same values.
 */
import type {
  Annotation,
  AnnotationType,
  FontStyle,
  LineEnding,
  NoteIcon,
  Point,
  Reply,
  ReviewStatus,
  StampAppearance,
} from "../../../src/lib/model/types";

/** Deterministic pseudo random source (mulberry32). */
export interface Random {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(values: readonly T[]): T;
  bool(): boolean;
}

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (values) => values[Math.floor(next() * values.length)],
    bool: () => next() < 0.5,
  };
}

export const ALL_ANNOTATION_TYPES: readonly AnnotationType[] = [
  "highlight",
  "underline",
  "strikeout",
  "squiggly",
  "ink",
  "line",
  "square",
  "circle",
  "polygon",
  "polyline",
  "freetext",
  "note",
  "stamp",
  "caret",
];

const TEXT_SAMPLES = [
  "",
  "plain",
  "Ärger & <Ümlaut> \"quoted\" 'single'",
  "line one\nline two\r\nline three",
  "  padded  ",
  "tab\there",
  "emoji 🎉 and 中文",
  '{"json":"like"}',
  "a]]>b",
];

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
const STATUSES: readonly ReviewStatus[] = [
  "none",
  "accepted",
  "rejected",
  "cancelled",
  "completed",
];

function coordinate(random: Random): number {
  // Mix of integers, short decimals and full-precision doubles.
  const value = random.next() * 800;
  switch (random.int(0, 2)) {
    case 0:
      return Math.round(value);
    case 1:
      return Math.round(value * 100) / 100;
    default:
      return value;
  }
}

function hex(random: Random): string {
  const value = random.int(0, 0xffffff).toString(16).padStart(6, "0");
  return `#${random.bool() ? value.toUpperCase() : value}`;
}

function isoDate(random: Random): string {
  const seconds = random.int(1_600_000_000, 1_900_000_000);
  const date = new Date(seconds * 1000 + (random.int(0, 3) === 0 ? random.int(1, 999) : 0));
  return random.int(0, 9) === 0 ? "" : date.toISOString();
}

function point(random: Random): Point {
  return { x: coordinate(random), y: coordinate(random) };
}

function points(random: Random, min: number, max: number): Point[] {
  return Array.from({ length: random.int(min, max) }, () => point(random));
}

function dash(random: Random): number[] {
  return random.bool() ? [] : Array.from({ length: random.int(1, 3) }, () => random.int(1, 9));
}

function font(random: Random): FontStyle {
  return {
    family: random.pick(["Helvetica", "Times", "Courier"] as const),
    size: random.pick([8, 10, 12, 14.5, 24]),
    bold: random.bool(),
    italic: random.bool(),
  };
}

function stampAppearance(random: Random): StampAppearance {
  switch (random.int(0, 3)) {
    case 0:
      return {
        kind: "image",
        dataUrl:
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      };
    case 1:
      return {
        kind: "text",
        label: random.pick(["APPROVED", "DRAFT", "PAID", "NOT APPROVED"]),
        color: hex(random),
      };
    case 2:
      return {
        kind: "text",
        label: "CUSTOM",
        subLabel: random.pick(["Test User, 01.01.2026", ""]),
        color: hex(random),
      };
    default:
      return {
        kind: "ink",
        strokes: [points(random, 2, 5), points(random, 1, 3)],
        color: hex(random),
        strokeWidth: random.int(1, 5),
        aspectRatio: random.next() * 4 + 0.5,
      };
  }
}

function reply(random: Random, index: number): Reply {
  return {
    id: `reply-${index}-${random.int(0, 1e6)}`,
    author: random.pick(["Test User", "Reviewer", ""]),
    contents: random.pick(TEXT_SAMPLES),
    createdAt: isoDate(random),
  };
}

function typeFields(random: Random, type: AnnotationType): Record<string, unknown> {
  switch (type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "squiggly":
      return {
        quadPoints: Array.from({ length: 8 * random.int(1, 3) }, () => coordinate(random)),
        ...(random.bool() ? { text: random.pick(TEXT_SAMPLES) } : {}),
      };
    case "ink":
      return {
        strokes: Array.from({ length: random.int(1, 3) }, () => points(random, 1, 6)),
        strokeWidth: random.int(0, 12),
      };
    case "line":
      return {
        start: point(random),
        end: point(random),
        strokeWidth: random.int(0, 10),
        lineStart: random.pick(LINE_ENDINGS),
        lineEnd: random.pick(LINE_ENDINGS),
        dash: dash(random),
        fillColor: random.bool() ? null : hex(random),
      };
    case "square":
    case "circle":
      return {
        strokeWidth: random.int(0, 10),
        fillColor: random.bool() ? null : hex(random),
        dash: dash(random),
      };
    case "polygon":
    case "polyline":
      return {
        vertices: points(random, 2, 6),
        strokeWidth: random.int(0, 10),
        fillColor: random.bool() ? null : hex(random),
        dash: dash(random),
      };
    case "freetext":
      return {
        text: random.pick(TEXT_SAMPLES),
        font: font(random),
        textColor: hex(random),
        align: random.pick(["left", "center", "right"] as const),
        fillColor: random.bool() ? null : hex(random),
        borderWidth: random.int(0, 4),
        ...(random.bool()
          ? {
              callout: {
                tip: point(random),
                ...(random.bool() ? { knee: point(random) } : {}),
                end: point(random),
                lineEnd: random.pick(LINE_ENDINGS),
                rd: Array.from({ length: 4 }, () => random.int(0, 20)),
              },
            }
          : {}),
      };
    case "caret":
      return {
        symbol: random.pick(["None", "P"] as const),
        rd: Array.from({ length: 4 }, () => random.int(0, 3)),
        ...(random.bool()
          ? { replaced: { quadPoints: Array.from({ length: 8 }, () => coordinate(random)) } }
          : {}),
      };
    case "note":
      return { icon: random.pick(NOTE_ICONS) };
    case "stamp":
      return {
        appearance: stampAppearance(random),
        isSignature: random.bool(),
        rotation: random.pick([0, 0, 90, 180, 270, 15]),
      };
  }
}

/**
 * Builds a random but valid annotation of the given type.
 *
 * @param random - Seeded source.
 * @param type - Annotation type.
 * @param pageId - Page the annotation is on.
 * @param index - Used to make ids unique.
 */
export function arbitraryAnnotation(
  random: Random,
  type: AnnotationType,
  pageId: string,
  index: number,
): Annotation {
  const x = coordinate(random);
  const y = coordinate(random);
  const annotation = {
    id:
      random.int(0, 4) === 0
        ? `annot-${index}`
        : `${index}-${random.int(0, 1e9).toString(36)}-ä&"<>`,
    pageId,
    rect: [x, y, x + random.int(1, 200), y + random.int(1, 200)] as const,
    color: hex(random),
    opacity: random.pick([1, 0.5, 0.25, 0]),
    author: random.pick(["Test User", "Reviewer <qa>", "", "Ünïcødé"]),
    subject: random.pick(["", "Highlight", "Signature", "Rectangle"]),
    contents: random.pick(TEXT_SAMPLES),
    createdAt: isoDate(random),
    modifiedAt: isoDate(random),
    status: random.pick(STATUSES),
    replies: Array.from({ length: random.int(0, 2) }, (_, i) => reply(random, index * 10 + i)),
    locked: random.bool(),
    ...(random.bool() ? { sourceId: `${random.int(1, 99)}R` } : {}),
    type,
    ...typeFields(random, type),
  };
  return annotation as unknown as Annotation;
}
