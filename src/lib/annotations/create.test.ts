import { describe, expect, it } from "vitest";
import { makeCreationContext, makeToolStyle } from "../../../tests/fixtures/annotationFactories";
import type { FieldType, StampAppearance } from "../model/types";
import {
  FIELD_SIZES,
  NOTE_SIZE,
  createFreeText,
  createInk,
  createLine,
  createNote,
  createPoly,
  createShape,
  createStamp,
  createTextMarkup,
  createWidget,
  uniqueFieldName,
} from "./create";

const ctx = makeCreationContext();

describe("createTextMarkup", () => {
  const quadPoints = [10, 30, 50, 30, 10, 20, 50, 20];

  it("uses the bounds of the quads as rectangle", () => {
    const markup = createTextMarkup(ctx, "highlight", makeToolStyle(), quadPoints, "marked");

    expect(markup).toMatchObject({
      type: "highlight",
      rect: [10, 20, 50, 30],
      quadPoints,
      text: "marked",
      subject: "Highlight",
    });
  });

  it.each([
    ["underline", "Underline"],
    ["strikeout", "Strikeout"],
    ["squiggly", "Squiggly"],
  ] as const)("names the subject of %s markup %s", (type, subject) => {
    expect(createTextMarkup(ctx, type, makeToolStyle(), quadPoints, "").subject).toBe(subject);
  });

  it("copies page, author, timestamps and style into a fresh unlocked annotation", () => {
    const style = makeToolStyle({ color: "#00FF00", opacity: 0.5 });

    const markup = createTextMarkup(ctx, "highlight", style, quadPoints, "");

    expect(markup).toMatchObject({
      pageId: "page-1",
      author: "Test User",
      createdAt: ctx.now,
      modifiedAt: ctx.now,
      color: "#00FF00",
      opacity: 0.5,
      contents: "",
      status: "none",
      replies: [],
      locked: false,
    });
    expect(markup.id).toEqual(expect.any(String));
  });

  it("gives every annotation its own id", () => {
    const a = createTextMarkup(ctx, "highlight", makeToolStyle(), quadPoints, "");
    const b = createTextMarkup(ctx, "highlight", makeToolStyle(), quadPoints, "");

    expect(a.id).not.toBe(b.id);
  });

  it("throws a RangeError without quad points", () => {
    expect(() => createTextMarkup(ctx, "highlight", makeToolStyle(), [], "")).toThrow(RangeError);
  });
});

describe("createInk", () => {
  it("encloses all strokes with half the stroke width plus one", () => {
    const strokes = [[{ x: 10, y: 10 }], [{ x: 30, y: 20 }]];

    const ink = createInk(ctx, makeToolStyle({ strokeWidth: 4 }), strokes);

    expect(ink).toMatchObject({
      type: "ink",
      rect: [7, 7, 33, 23],
      strokes,
      strokeWidth: 4,
      subject: "Free Hand",
    });
  });

  it("throws a RangeError for strokes without points", () => {
    expect(() => createInk(ctx, makeToolStyle(), [[]])).toThrow(RangeError);
  });
});

describe("createLine", () => {
  const start = { x: 10, y: 10 };
  const end = { x: 110, y: 10 };

  it("creates a plain line without endings", () => {
    const line = createLine(ctx, makeToolStyle(), start, end, false);

    expect(line).toMatchObject({
      type: "line",
      start,
      end,
      lineStart: "None",
      lineEnd: "None",
      subject: "Line",
    });
  });

  it("adds an open arrow at the end for arrows", () => {
    const arrow = createLine(ctx, makeToolStyle(), start, end, true);

    expect(arrow).toMatchObject({ lineStart: "None", lineEnd: "OpenArrow", subject: "Arrow" });
  });

  it("grows the rectangle so arrow heads fit", () => {
    const line = createLine(ctx, makeToolStyle({ strokeWidth: 2 }), start, end, true);

    expect(line.rect).toEqual([2, 2, 118, 18]);
  });

  it("copies stroke width, dash and fill from the style", () => {
    const style = makeToolStyle({ strokeWidth: 3, dash: [4, 2], fillColor: "#FFFFFF" });

    const line = createLine(ctx, style, start, end, false);

    expect(line).toMatchObject({ strokeWidth: 3, dash: [4, 2], fillColor: "#FFFFFF" });
  });
});

describe("createShape", () => {
  it("creates a rectangle", () => {
    const style = makeToolStyle({ strokeWidth: 5, fillColor: "#123456", dash: [3] });

    const shape = createShape(ctx, "square", style, [0, 0, 10, 20]);

    expect(shape).toMatchObject({
      type: "square",
      rect: [0, 0, 10, 20],
      subject: "Rectangle",
      strokeWidth: 5,
      fillColor: "#123456",
      dash: [3],
    });
  });

  it("creates an ellipse", () => {
    const shape = createShape(ctx, "circle", makeToolStyle(), [0, 0, 10, 20]);

    expect(shape).toMatchObject({ type: "circle", subject: "Ellipse" });
  });
});

describe("createPoly", () => {
  const vertices = [
    { x: 0, y: 0 },
    { x: 50, y: 20 },
  ];

  it("creates a polygon enclosing its vertices", () => {
    const poly = createPoly(ctx, "polygon", makeToolStyle({ strokeWidth: 2 }), vertices);

    expect(poly).toMatchObject({
      type: "polygon",
      subject: "Polygon",
      rect: [-2, -2, 52, 22],
      vertices,
      strokeWidth: 2,
    });
  });

  it("creates a polyline", () => {
    const poly = createPoly(ctx, "polyline", makeToolStyle(), vertices);

    expect(poly).toMatchObject({ type: "polyline", subject: "Polyline" });
  });

  it("throws a RangeError without vertices", () => {
    expect(() => createPoly(ctx, "polygon", makeToolStyle(), [])).toThrow(RangeError);
  });
});

describe("createFreeText", () => {
  it("creates a left-aligned text box using the style's font and colours", () => {
    const style = makeToolStyle({ textColor: "#111111", fillColor: "#EEEEEE", strokeWidth: 1 });

    const box = createFreeText(ctx, style, [0, 0, 100, 40], "Hello");

    expect(box).toMatchObject({
      type: "freetext",
      subject: "Free Text",
      rect: [0, 0, 100, 40],
      text: "Hello",
      font: style.font,
      textColor: "#111111",
      align: "left",
      fillColor: "#EEEEEE",
      borderWidth: 1,
    });
  });

  it("accepts empty text", () => {
    expect(createFreeText(ctx, makeToolStyle(), [0, 0, 1, 1], "").text).toBe("");
  });
});

describe("createNote", () => {
  it("places the icon with its top-left corner at the point", () => {
    const note = createNote(ctx, makeToolStyle(), { x: 100, y: 200 }, "Check this");

    expect(note).toMatchObject({
      type: "note",
      icon: "Comment",
      subject: "Note",
      contents: "Check this",
      rect: [100, 200 - NOTE_SIZE, 100 + NOTE_SIZE, 200],
    });
  });
});

describe("createStamp", () => {
  const center = { x: 100, y: 100 };

  it("centres a text stamp on the point and names it after its label", () => {
    const appearance = { kind: "text", label: "Approved", color: "#15803D" } as const;

    const stamp = createStamp(ctx, appearance, center, 80, 40, false);

    expect(stamp).toMatchObject({
      type: "stamp",
      rect: [60, 80, 140, 120],
      subject: "Approved",
      color: "#15803D",
      opacity: 1,
      appearance,
      isSignature: false,
      rotation: 0,
    });
  });

  it("uses black and the subject Stamp for image stamps", () => {
    const appearance = { kind: "image", dataUrl: "data:image/png;base64,AAAA" } as const;

    const stamp = createStamp(ctx, appearance, center, 10, 10, false);

    expect(stamp).toMatchObject({ color: "#000000", subject: "Stamp" });
  });

  it("uses the ink colour and the subject Stamp for ink stamps", () => {
    const appearance: StampAppearance = {
      kind: "ink",
      strokes: [[{ x: 0, y: 0 }]],
      color: "#0000FF",
      strokeWidth: 2,
      aspectRatio: 2,
    };

    const stamp = createStamp(ctx, appearance, center, 10, 10, false);

    expect(stamp).toMatchObject({ color: "#0000FF", subject: "Stamp" });
  });

  it("names placed signatures Signature regardless of appearance", () => {
    const appearance = { kind: "text", label: "A. User", color: "#000000" } as const;

    const stamp = createStamp(ctx, appearance, center, 10, 10, true);

    expect(stamp).toMatchObject({ subject: "Signature", isSignature: true });
  });

  it("collapses to a point for zero size", () => {
    const appearance = { kind: "image", dataUrl: "data:," } as const;

    expect(createStamp(ctx, appearance, center, 0, 0, false).rect).toEqual([100, 100, 100, 100]);
  });
});

describe("createWidget", () => {
  it("creates a text field with defaults", () => {
    const widget = createWidget("page-2", "text", [0, 0, 160, 22], "Text 1");

    expect(widget).toMatchObject({
      pageId: "page-2",
      type: "text",
      rect: [0, 0, 160, 22],
      name: "Text 1",
      options: [],
      exportValue: "Yes",
      multiSelect: false,
      multiline: false,
      editable: false,
      required: false,
      readOnly: false,
      maxLength: null,
      fontSize: 11,
      tooltip: "",
    });
    expect(widget.id).toEqual(expect.any(String));
  });

  it.each(["listbox", "combobox"] as const)("gives a %s three placeholder options", (type) => {
    const widget = createWidget("page-1", type, [0, 0, 1, 1], "Choice 1");

    expect(widget.options).toEqual(["Option 1", "Option 2", "Option 3"]);
  });

  it("uses the given export value for radio buttons", () => {
    const widget = createWidget("page-1", "radio", [0, 0, 16, 16], "Group 1", "Choice2");

    expect(widget.exportValue).toBe("Choice2");
    expect(widget.options).toEqual([]);
  });
});

describe("FIELD_SIZES", () => {
  it("defines a positive default size for every field type", () => {
    const types: FieldType[] = ["text", "checkbox", "radio", "listbox", "combobox", "signature"];

    for (const type of types) {
      expect(FIELD_SIZES[type].width).toBeGreaterThan(0);
      expect(FIELD_SIZES[type].height).toBeGreaterThan(0);
    }
  });

  it("sizes check boxes and radio buttons 12 × 12 (1.2 × the default font size 10, spec-form-designer FD4)", () => {
    expect(FIELD_SIZES.checkbox).toEqual({ width: 12, height: 12 });
    expect(FIELD_SIZES.radio).toEqual({ width: 12, height: 12 });
  });
});

describe("uniqueFieldName", () => {
  it("starts numbering at 1", () => {
    expect(uniqueFieldName("Text", new Set())).toBe("Text 1");
  });

  it("returns the first gap in the numbering", () => {
    expect(uniqueFieldName("Text", new Set(["Text 1", "Text 3"]))).toBe("Text 2");
  });

  it("continues after the last taken number", () => {
    expect(uniqueFieldName("Box", new Set(["Box 1", "Box 2"]))).toBe("Box 3");
  });

  it("ignores names with other prefixes", () => {
    expect(uniqueFieldName("Text", new Set(["Check 1"]))).toBe("Text 1");
  });
});
