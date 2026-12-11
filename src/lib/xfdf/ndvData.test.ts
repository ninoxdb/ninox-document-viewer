import { describe, expect, it } from "vitest";
import type { StampAnnotation, TextMarkupAnnotation } from "../model/types";
import { makeAnnotation, makeSquare } from "../../../tests/fixtures/factories";
import {
  applyAnnotationOverrides,
  applyReplyOverrides,
  diffAnnotation,
  diffReply,
} from "./ndvData";

const reply = {
  id: "r1",
  author: "Test User",
  contents: "Hi",
  createdAt: "2026-01-01T10:00:00.000Z",
};

function makeStamp(overrides: Partial<StampAnnotation> = {}): StampAnnotation {
  return makeAnnotation<StampAnnotation>({
    type: "stamp",
    appearance: { kind: "text", label: "PAID", color: "#00AA00" },
    isSignature: false,
    rotation: 0,
    ...overrides,
  });
}

describe("diffAnnotation", () => {
  it("returns no overrides when the reparsed annotation is identical", () => {
    const square = makeSquare();
    expect(diffAnnotation(square, structuredClone(square))).toEqual({});
  });

  it("lists properties that changed, deeply compared", () => {
    const square = makeSquare({ dash: [3, 1], sourceId: "7R" });
    const reparsed = { ...square, dash: [3], sourceId: undefined, color: "#000000" };
    expect(diffAnnotation(square, reparsed)).toEqual({
      dash: [3, 1],
      sourceId: "7R",
      color: square.color,
    });
  });

  it("never lists structural properties carried by other XFDF elements", () => {
    const square = makeSquare({ status: "accepted", replies: [reply] });
    const reparsed = { ...square, status: "none" as const, replies: [], pageId: "other" };
    expect(diffAnnotation(square, reparsed)).toEqual({});
  });

  it("compares nested objects such as stamp appearances", () => {
    const stamp = makeStamp();
    const reparsed = makeStamp({
      ...stamp,
      appearance: { kind: "text", label: "PAID", color: "#000000" },
    });
    expect(diffAnnotation(stamp, reparsed)).toEqual({ appearance: stamp.appearance });
  });

  it("lists every allowed property when the element could not be read", () => {
    const square = makeSquare();
    const overrides = diffAnnotation(square, null);
    expect(overrides).toMatchObject({ id: square.id, strokeWidth: 2, fillColor: null, dash: [] });
    expect(overrides).not.toHaveProperty("type");
  });

  it("skips optional properties that are undefined", () => {
    const markup = makeAnnotation<TextMarkupAnnotation>({
      type: "highlight",
      quadPoints: [0, 1, 1, 1, 0, 0, 1, 0],
      text: undefined,
    });
    expect(diffAnnotation(markup, { ...markup })).toEqual({});
  });
});

describe("diffReply", () => {
  it("lists changed reply properties", () => {
    expect(diffReply(reply, { ...reply, createdAt: "" })).toEqual({ createdAt: reply.createdAt });
  });

  it("returns every property when the reply could not be read", () => {
    expect(diffReply(reply, null)).toEqual(reply);
  });
});

describe("applyAnnotationOverrides", () => {
  it("applies valid overrides for the annotation's type", () => {
    const stamp = makeStamp();
    const appearance = {
      kind: "ink" as const,
      strokes: [[{ x: 0, y: 0 }]],
      color: "#000000",
      strokeWidth: 2,
      aspectRatio: 3,
    };
    const { result, rejected } = applyAnnotationOverrides(stamp, {
      appearance,
      isSignature: true,
      sourceId: "3R",
    });
    expect(result).toEqual({ ...stamp, appearance, isSignature: true, sourceId: "3R" });
    expect(rejected).toEqual([]);
  });

  it("accepts image and text appearances with an optional sub-label", () => {
    const stamp = makeStamp();
    expect(
      applyAnnotationOverrides(stamp, {
        appearance: { kind: "image", dataUrl: "data:image/png;base64,AA" },
      }).rejected,
    ).toEqual([]);
    expect(
      applyAnnotationOverrides(stamp, {
        appearance: { kind: "text", label: "A", subLabel: "B", color: "#000000" },
      }).rejected,
    ).toEqual([]);
  });

  it("rejects values of the wrong shape and keys of other types", () => {
    const square = makeSquare();
    const { result, rejected } = applyAnnotationOverrides(square, {
      strokeWidth: "wide",
      rect: [1, 2, 3],
      appearance: { kind: "image", dataUrl: "x" },
      type: "circle",
      fillColor: "#123456",
    });
    expect(result).toEqual({ ...square, fillColor: "#123456" });
    expect(rejected).toEqual(["strokeWidth", "rect", "appearance", "type"]);
  });

  it("rejects malformed nested values", () => {
    const stamp = makeStamp();
    const { rejected } = applyAnnotationOverrides(stamp, {
      appearance: {
        kind: "ink",
        strokes: [[{ x: "0", y: 0 }]],
        color: "#000",
        strokeWidth: 1,
        aspectRatio: 1,
      },
    });
    expect(rejected).toEqual(["appearance"]);
    expect(applyAnnotationOverrides(stamp, { appearance: { kind: "video" } }).rejected).toEqual([
      "appearance",
    ]);
    expect(applyAnnotationOverrides(stamp, { appearance: [] }).rejected).toEqual(["appearance"]);
  });

  it("validates type-specific properties of every annotation family", () => {
    const line = makeAnnotation({
      type: "line",
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      strokeWidth: 1,
      lineStart: "None",
      lineEnd: "None",
      dash: [],
      fillColor: null,
    });
    expect(
      applyAnnotationOverrides(line, { lineStart: "OpenArrow", lineEnd: "Arrow", start: { x: 1 } })
        .rejected,
    ).toEqual(["lineEnd", "start"]);
    const freetext = makeAnnotation({
      type: "freetext",
      text: "",
      font: { family: "Helvetica", size: 12, bold: false, italic: false },
      textColor: "#000000",
      align: "left",
      fillColor: null,
      borderWidth: 0,
    });
    expect(
      applyAnnotationOverrides(freetext, {
        font: { family: "Arial", size: 12, bold: false, italic: false },
        align: "justify",
      }).rejected,
    ).toEqual(["font", "align"]);
    const note = makeAnnotation({ type: "note", icon: "Note" });
    expect(applyAnnotationOverrides(note, { icon: "Star" }).rejected).toEqual(["icon"]);
  });

  it("ignores overrides that are not an object", () => {
    const square = makeSquare();
    expect(applyAnnotationOverrides(square, "nope")).toEqual({ result: square, rejected: [] });
    expect(applyAnnotationOverrides(square, null)).toEqual({ result: square, rejected: [] });
  });
});

describe("applyReplyOverrides", () => {
  it("applies valid reply overrides and rejects others", () => {
    const { result, rejected } = applyReplyOverrides(reply, { createdAt: "", author: 3, extra: 1 });
    expect(result).toEqual({ ...reply, createdAt: "" });
    expect(rejected).toEqual(["author", "extra"]);
  });
});
