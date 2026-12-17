// @vitest-environment node
// pdf.js runs with its fake worker in Node; jsdom would make it try a real Worker.
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { makePage } from "../../../tests/fixtures/factories";
import { buildAnnotatedPdf, buildFormPdf } from "../../../tests/fixtures/xfdf/syntheticPdf";
import {
  importPageAnnotations,
  readAnnotationExtras,
  toPdfJsAnnotation,
  type PdfAnnotationExtras,
} from "./importAnnotations";

const page = makePage({ id: "page-1" });

/** Minimal pdf.js-like item; tests override what they need. */
function item(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "1R",
    subtype: "Square",
    rect: [0, 0, 10, 10],
    color: new Uint8ClampedArray([255, 0, 0]),
    annotationFlags: 4,
    borderStyle: { width: 1, rawWidth: 1, style: 1, dashArray: [3] },
    contentsObj: { str: "", dir: "ltr" },
    titleObj: { str: "Test User", dir: "ltr" },
    creationDate: "D:20260101000000Z",
    modificationDate: "D:20260102000000Z",
    ...overrides,
  };
}

function importItems(items: unknown[], extras?: Map<string, PdfAnnotationExtras>) {
  return importPageAnnotations(items, "page-1", page, extras);
}

async function pdfJsItems(
  bytes: Uint8Array,
  password?: string,
  pageNumber = 1,
): Promise<unknown[]> {
  // pdf.js 6 moved destroy() from the document to the loading task.
  const task = getDocument({ data: bytes.slice(), password, verbosity: 0 });
  try {
    return await (await (await task.promise).getPage(pageNumber)).getAnnotations();
  } finally {
    await task.destroy();
  }
}

describe("toPdfJsAnnotation", () => {
  it("returns null for items without id or subtype", () => {
    expect(toPdfJsAnnotation(null)).toBeNull();
    expect(toPdfJsAnnotation("1R")).toBeNull();
    expect(toPdfJsAnnotation({ id: "1R" })).toBeNull();
    expect(toPdfJsAnnotation({ subtype: "Square" })).toBeNull();
  });

  it("reads typed arrays, index-keyed objects and nested text objects", () => {
    const parsed = toPdfJsAnnotation(
      item({
        quadPoints: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]),
        inkLists: [{ 0: 1, 1: 2 }, "bad", [3, 4]],
        defaultAppearanceData: { fontName: "Helv", fontSize: 9, fontColor: { 0: 0, 1: 0, 2: 255 } },
        contentsObj: { str: "Hi" },
        titleObj: "not an object",
      }),
    );
    expect(parsed).toMatchObject({
      quadPoints: [1, 2, 3, 4, 5, 6, 7, 8],
      inkLists: [
        [1, 2],
        [3, 4],
      ],
      defaultAppearanceData: { fontName: "Helv", fontSize: 9, fontColor: "#0000FF" },
      contents: "Hi",
      title: "",
      color: "#FF0000",
    });
  });

  it("drops malformed values instead of failing", () => {
    const parsed = toPdfJsAnnotation({
      id: "1R",
      subtype: "Line",
      rect: [0, 0, "x", 1],
      lineCoordinates: { 0: "a" },
      borderStyle: "thick",
      fieldValue: 5,
      options: [{ exportValue: "a" }, { displayValue: "B" }, "junk"],
      lineEndings: ["Circle", 3],
      defaultAppearanceData: {},
      opacity: Number.NaN,
    });
    expect(parsed).toMatchObject({
      rect: null,
      lineCoordinates: null,
      borderStyle: null,
      fieldValue: null,
      opacity: null,
      options: [
        { exportValue: "a", displayValue: "a" },
        { exportValue: "B", displayValue: "B" },
      ],
      lineEndings: ["Circle", "3"],
      defaultAppearanceData: { fontName: "", fontSize: 0, fontColor: null },
      inkLists: [],
    });
  });

  it("keeps string array field values and fills border style defaults", () => {
    expect(toPdfJsAnnotation(item({ fieldValue: ["a", 1, "b"], borderStyle: {} }))).toMatchObject({
      fieldValue: ["a", "b"],
      borderStyle: { width: 1, rawWidth: 1, style: 1, dashArray: [] },
    });
  });
});

describe("importPageAnnotations", () => {
  it("maps common properties and records the pdf.js id as source", () => {
    const { annotations, importedIds } = importItems([
      item({ contentsObj: { str: "Look" }, annotationFlags: 4 | 128 }),
    ]);
    expect(annotations).toEqual([
      {
        id: "0:1R",
        pageId: "page-1",
        rect: [0, 0, 10, 10],
        color: "#FF0000",
        opacity: 1,
        author: "Test User",
        subject: "",
        contents: "Look",
        createdAt: "2026-01-01T00:00:00.000Z",
        modifiedAt: "2026-01-02T00:00:00.000Z",
        status: "none",
        replies: [],
        locked: true,
        sourceId: "1R",
        type: "square",
        strokeWidth: 1,
        fillColor: null,
        dash: [],
      },
    ]);
    expect(importedIds).toEqual(["1R"]);
  });

  it("uses /NM, /Subj, /IC and /CA from the extras", () => {
    const extras = new Map([
      [
        "1R",
        {
          name: "nm-1",
          subject: "Rectangle",
          interiorColor: "#00FF00",
          opacity: 0.4,
          borderWidth: 0,
        },
      ],
    ]);
    expect(importItems([item({})], extras).annotations[0]).toMatchObject({
      id: "nm-1",
      subject: "Rectangle",
      fillColor: "#00FF00",
      opacity: 0.4,
      strokeWidth: 0,
    });
  });

  it("falls back to the pdf.js id when /NM repeats on the page", () => {
    const extras = new Map([
      ["1R", { name: "same" }],
      ["2R", { name: "same" }],
    ]);
    const { annotations } = importItems([item({}), item({ id: "2R" })], extras);
    expect(annotations.map((a) => a.id)).toEqual(["same", "0:2R"]);
  });

  it("uses default colours, PDF default width and missing dates when pdf.js reports none", () => {
    const { annotations } = importItems([
      item({
        color: null,
        borderStyle: { width: 0, rawWidth: 1, style: 1, dashArray: [3] },
        creationDate: null,
        modificationDate: "D:2026",
      }),
      item({
        id: "2R",
        subtype: "Highlight",
        color: null,
        borderStyle: null,
        creationDate: null,
        modificationDate: null,
      }),
    ]);
    expect(annotations[0]).toMatchObject({
      color: "#000000",
      strokeWidth: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      modifiedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(annotations[1]).toMatchObject({ color: "#FFFF00", createdAt: "", modifiedAt: "" });
  });

  it("uses the unclamped raw width and dash pattern of dashed borders", () => {
    const { annotations } = importItems([
      item({
        subtype: "Circle",
        borderStyle: { width: 1, rawWidth: 40, style: 2, dashArray: [4, 2] },
      }),
    ]);
    expect(annotations[0]).toMatchObject({ type: "circle", strokeWidth: 40, dash: [4, 2] });
  });

  it("normalizes quad points to TL, TR, BL, BR and grows the rect to contain them", () => {
    const { annotations } = importItems([
      item({
        subtype: "Squiggly",
        rect: [10, 63, 110, 77],
        quadPoints: new Float32Array([10, 70, 110, 70, 10, 90.00000762939453, 110, 90]),
        overlaidText: "word",
      }),
    ]);
    expect(annotations[0]).toMatchObject({
      type: "squiggly",
      rect: [10, 63, 110, 90],
      quadPoints: [10, 90, 110, 90, 10, 70, 110, 70],
      text: "word",
    });
  });

  it("derives a quad from the rect when pdf.js drops the quad points", () => {
    const { annotations } = importItems([
      item({ subtype: "StrikeOut", quadPoints: null, overlaidText: "" }),
    ]);
    expect(annotations[0]).toMatchObject({
      type: "strikeout",
      quadPoints: [0, 10, 10, 10, 0, 0, 10, 0],
    });
    expect(annotations[0]).not.toHaveProperty("text");
  });

  it("maps every markup subtype", () => {
    const subtypes = ["Highlight", "Underline", "StrikeOut", "Squiggly"];
    const { annotations } = importItems(
      subtypes.map((subtype, i) => item({ id: `${i + 1}R`, subtype })),
    );
    expect(annotations.map((a) => a.type)).toEqual([
      "highlight",
      "underline",
      "strikeout",
      "squiggly",
    ]);
  });

  it("maps ink strokes and skips ink without points", () => {
    const { annotations, importedIds } = importItems([
      item({ subtype: "Ink", inkLists: [new Float32Array([1, 2, 3, 4]), []], opacity: 0.5 }),
      item({ id: "2R", subtype: "Ink", inkLists: [] }),
    ]);
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      type: "ink",
      opacity: 0.5,
      strokes: [
        [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
      ],
    });
    expect(importedIds).toEqual(["1R"]);
  });

  it("maps lines with endings and skips lines without coordinates", () => {
    const { annotations } = importItems([
      item({ subtype: "Line", lineCoordinates: [1, 2, 3, 4], lineEndings: ["Circle", "Bogus"] }),
      item({ id: "2R", subtype: "Line", lineCoordinates: [1, 2] }),
      item({ id: "3R", subtype: "Line" }),
    ]);
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      type: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 },
      lineStart: "Circle",
      lineEnd: "None",
      fillColor: null,
    });
  });

  it("maps polygons and polylines and skips those with fewer than two vertices", () => {
    const { annotations } = importItems([
      item({ subtype: "Polygon", vertices: new Float32Array([0, 0, 5, 5, 10, 0]) }),
      item({ id: "2R", subtype: "PolyLine", vertices: [0, 0, 5, 5] }),
      item({ id: "3R", subtype: "Polygon", vertices: [0, 0] }),
      item({ id: "4R", subtype: "PolyLine" }),
    ]);
    expect(annotations.map((a) => a.type)).toEqual(["polygon", "polyline"]);
  });

  it("maps free text font, colours and alignment from pdf.js data and extras", () => {
    const extras = new Map([
      [
        "1R",
        {
          defaultAppearance: "/Helv 0 Tf 0 0 1 rg 1 0 0 RG",
          defaultStyle: "font: Times 11pt; font-style: italic; text-align: right",
          align: 1,
          interiorColor: "#FFFF00",
          borderWidth: 2,
        },
      ],
    ]);
    const { annotations } = importItems(
      [
        item({
          subtype: "FreeText",
          contentsObj: { str: "Hello" },
          defaultAppearanceData: { fontName: "Helv", fontSize: 14, fontColor: [0, 128, 0] },
        }),
      ],
      extras,
    );
    expect(annotations[0]).toMatchObject({
      type: "freetext",
      text: "Hello",
      contents: "",
      font: { family: "Times", size: 14, bold: false, italic: true },
      textColor: "#008000",
      align: "center",
      fillColor: "#FFFF00",
      borderWidth: 2,
      color: "#FF0000",
    });
  });

  it("falls back to defaults for free text without appearance data", () => {
    const { annotations } = importItems([
      item({
        subtype: "FreeText",
        color: null,
        borderStyle: { width: 0, rawWidth: 1, style: 1, dashArray: [] },
      }),
      item({
        id: "2R",
        subtype: "FreeText",
        borderStyle: { width: 3, rawWidth: 3, style: 1, dashArray: [] },
      }),
    ]);
    expect(annotations[0]).toMatchObject({
      font: { family: "Helvetica", size: 12, bold: false, italic: false },
      textColor: "#000000",
      align: "left",
      fillColor: null,
      borderWidth: 0,
      color: "#000000",
    });
    expect(annotations[1]).toMatchObject({ fillColor: "#FF0000", borderWidth: 3 });
  });

  it("maps sticky note icons, preferring /Name from the extras over pdf.js NoIcon", () => {
    const extras = new Map([["2R", { icon: "Key" }]]);
    const { annotations } = importItems(
      [
        item({ subtype: "Text", name: "Help" }),
        item({ id: "2R", subtype: "Text", name: "NoIcon" }),
        item({ id: "3R", subtype: "Text", name: "Star" }),
      ],
      extras,
    );
    expect(annotations.map((a) => a.type === "note" && a.icon)).toEqual(["Help", "Key", "Note"]);
  });

  it("reads review state written as UTF-16 with BOM by earlier versions", () => {
    const utf16 = (text: string) => "\u00fe\u00ff" + [...text].map((c) => "\u0000" + c).join("");
    const { annotations } = importItems([
      item({ subtype: "Text", name: "Comment" }),
      item({
        id: "2R",
        subtype: "Text",
        inReplyTo: "1R",
        stateModel: utf16("Review"),
        state: utf16("Cancelled"),
      }),
    ]);
    expect(annotations[0].status).toBe("cancelled");
  });

  it("attaches replies and the latest review state, following reply chains", () => {
    const { annotations, importedIds } = importItems([
      item({ subtype: "Text", name: "Comment", popupRef: "9R" }),
      item({
        id: "2R",
        subtype: "Text",
        inReplyTo: "1R",
        replyType: "R",
        contentsObj: { str: "Yes" },
      }),
      item({
        id: "3R",
        subtype: "Text",
        inReplyTo: "2R",
        replyType: "R",
        contentsObj: { str: "No" },
        creationDate: null,
      }),
      item({
        id: "4R",
        subtype: "Text",
        inReplyTo: "1R",
        stateModel: "Review",
        state: "Rejected",
        modificationDate: "D:20260301000000Z",
      }),
      item({
        id: "5R",
        subtype: "Text",
        inReplyTo: "1R",
        stateModel: "Review",
        state: "Accepted",
        modificationDate: "D:20260201000000Z",
      }),
      item({ id: "6R", subtype: "Text", inReplyTo: "1R", stateModel: "Marked", state: "Marked" }),
      item({ id: "7R", subtype: "Text", inReplyTo: "1R", stateModel: "Review", state: "Bogus" }),
    ]);
    expect(annotations).toHaveLength(1);
    expect(annotations[0].status).toBe("rejected");
    expect(annotations[0].replies).toEqual([
      {
        id: "0:2R",
        author: "Test User",
        contents: "Yes",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "0:3R",
        author: "Test User",
        contents: "No",
        createdAt: "2026-01-02T00:00:00.000Z",
      },
    ]);
    expect(importedIds).toEqual(["1R", "9R", "2R", "3R", "4R", "5R"]);
  });

  it("leaves replies to annotations it does not import, group members and cycles to pdf.js", () => {
    const { annotations, importedIds } = importItems([
      item({ subtype: "Stamp" }),
      item({ id: "2R", subtype: "Text", inReplyTo: "1R", replyType: "R" }),
      item({ id: "3R", subtype: "Square", inReplyTo: "1R", replyType: "Group" }),
      item({ id: "4R", subtype: "Text", inReplyTo: "5R" }),
      item({ id: "5R", subtype: "Text", inReplyTo: "4R" }),
    ]);
    expect(annotations).toEqual([]);
    expect(importedIds).toEqual([]);
  });

  // spec AP3.6: carets are imported now (see importAnnotations.calloutCaret.test.ts).
  it("does not import stamps, links, file attachments, popups or items without rect", () => {
    const { annotations, importedIds } = importItems([
      item({ subtype: "Stamp" }),
      item({ id: "2R", subtype: "Link" }),
      item({ id: "3R", subtype: "FileAttachment" }),
      item({ id: "4R", subtype: "Sound" }),
      item({ id: "5R", subtype: "Popup" }),
      item({ id: "6R", rect: null }),
      { not: "an annotation" },
    ]);
    expect(annotations).toEqual([]);
    expect(importedIds).toEqual([]);
  });

  it("imports a caret item as a caret annotation (AP3.6)", () => {
    const { annotations, importedIds } = importItems([
      item({ id: "4R", subtype: "Caret", contentsObj: { str: "insert me" } }),
    ]);
    expect(annotations).toMatchObject([{ type: "caret", contents: "insert me", sourceId: "4R" }]);
    expect(importedIds).toEqual(["4R"]);
  });

  it("maps text widgets with their flags and value", () => {
    const { widgets, formValues, importedIds } = importItems([
      item({
        id: "9R",
        subtype: "Widget",
        fieldType: "Tx",
        fieldName: "person.name",
        fieldValue: "Jane",
        maxLen: 20,
        required: true,
        readOnly: true,
        multiLine: true,
        alternativeText: "Your name",
        defaultAppearanceData: { fontName: "Helv", fontSize: 11, fontColor: [0, 0, 255] },
        backgroundColor: [255, 255, 255],
        borderColor: null,
      }),
    ]);
    expect(widgets).toEqual([
      {
        id: "page-1:9R",
        pageId: "page-1",
        rect: [0, 0, 10, 10],
        name: "person.name",
        type: "text",
        options: [],
        exportValue: "",
        multiSelect: false,
        multiline: true,
        editable: false,
        required: true,
        readOnly: true,
        maxLength: 20,
        fontSize: 11,
        textColor: "#0000FF",
        backgroundColor: "#FFFFFF",
        borderColor: null,
        tooltip: "Your name",
        sourceId: "9R",
      },
    ]);
    expect(formValues).toEqual({ "person.name": "Jane" });
    expect(importedIds).toEqual(["9R"]);
  });

  it("maps checkboxes; a shared name is on when any widget is on", () => {
    const box = (id: string, exportValue: string, fieldValue: string) =>
      item({
        id,
        subtype: "Widget",
        fieldType: "Btn",
        checkBox: true,
        fieldName: "box",
        exportValue,
        fieldValue,
      });
    const { widgets, formValues } = importItems([
      box("1R", "A", "B"),
      box("2R", "B", "B"),
      item({
        id: "3R",
        subtype: "Widget",
        fieldType: "Btn",
        checkBox: true,
        fieldName: "off",
        fieldValue: "Off",
        exportValue: "Yes",
      }),
    ]);
    expect(widgets.map((w) => [w.type, w.exportValue])).toEqual([
      ["checkbox", "A"],
      ["checkbox", "B"],
      ["checkbox", "Yes"],
    ]);
    expect(formValues).toEqual({ box: true, off: false });
  });

  it("maps radio buttons with their button value and the group value", () => {
    const radio = (id: string, buttonValue: string, fieldValue?: string) =>
      item({
        id,
        subtype: "Widget",
        fieldType: "Btn",
        radioButton: true,
        fieldName: "plan",
        buttonValue,
        fieldValue,
      });
    const selected = importItems([radio("1R", "Basic", "Pro"), radio("2R", "Pro", "Pro")]);
    expect(selected.widgets.map((w) => w.exportValue)).toEqual(["Basic", "Pro"]);
    expect(selected.formValues).toEqual({ plan: "Pro" });
    expect(importItems([radio("1R", "Basic", "Off")]).formValues).toEqual({ plan: "" });
    expect(importItems([radio("1R", "Basic")]).formValues).toEqual({ plan: "" });
  });

  it("maps combo boxes and list boxes with options and selection", () => {
    const options = [
      { exportValue: "de", displayValue: "German" },
      { exportValue: "en", displayValue: "English" },
    ];
    const { widgets, formValues } = importItems([
      item({
        id: "1R",
        subtype: "Widget",
        fieldType: "Ch",
        combo: true,
        fieldFlags: 1 << 18,
        fieldName: "lang",
        options,
        fieldValue: ["en"],
      }),
      item({
        id: "2R",
        subtype: "Widget",
        fieldType: "Ch",
        multiSelect: true,
        fieldName: "langs",
        options,
        fieldValue: ["de", "en"],
      }),
      item({
        id: "3R",
        subtype: "Widget",
        fieldType: "Ch",
        fieldName: "single",
        options,
        fieldValue: "de",
      }),
      item({ id: "4R", subtype: "Widget", fieldType: "Ch", fieldName: "none", options }),
      item({
        id: "5R",
        subtype: "Widget",
        fieldType: "Ch",
        combo: true,
        fieldName: "empty",
        options,
        fieldValue: [],
      }),
    ]);
    expect(widgets[0]).toMatchObject({ type: "combobox", editable: true, options: ["de", "en"] });
    expect(widgets[1]).toMatchObject({ type: "listbox", multiSelect: true, editable: false });
    expect(formValues).toEqual({
      lang: "en",
      langs: ["de", "en"],
      single: ["de"],
      none: [],
      empty: "",
    });
  });

  it("maps signature fields without a value", () => {
    const { widgets, formValues } = importItems([
      item({
        subtype: "Widget",
        fieldType: "Sig",
        fieldName: "sign",
        defaultAppearanceData: { fontSize: 0 },
      }),
    ]);
    expect(widgets[0]).toMatchObject({ type: "signature", fontSize: 12 });
    expect(formValues).toEqual({});
  });

  it("does not import push buttons, hidden, unnamed or unknown widgets", () => {
    const { widgets, importedIds } = importItems([
      item({ id: "1R", subtype: "Widget", fieldType: "Btn", pushButton: true, fieldName: "go" }),
      item({ id: "2R", subtype: "Widget", fieldType: "Tx", fieldName: "hidden", hidden: true }),
      item({ id: "3R", subtype: "Widget", fieldType: "Tx" }),
      item({ id: "4R", subtype: "Widget", fieldType: "Xx", fieldName: "odd" }),
      item({ id: "5R", subtype: "Widget", fieldName: "untyped" }),
      item({ id: "6R", subtype: "Widget", fieldType: "Tx", fieldName: "norect", rect: undefined }),
    ]);
    expect(widgets).toEqual([]);
    expect(importedIds).toEqual([]);
  });

  it("imports every supported type from a synthetic PDF rendered by pdf.js", async () => {
    const { bytes, ids } = await buildAnnotatedPdf();
    const extras = await readAnnotationExtras(bytes);
    const result = importPageAnnotations(await pdfJsItems(bytes), "page-1", page, extras);
    const byId = new Map(result.annotations.map((a) => [a.sourceId, a]));

    expect(result.annotations.map((a) => a.type).sort()).toEqual(
      [
        "caret",
        "circle",
        "freetext",
        "highlight",
        "ink",
        "line",
        "note",
        "polygon",
        "polyline",
        "square",
        "squiggly",
        "strikeout",
        "underline",
      ].sort(),
    );
    expect(byId.get(ids.highlight)).toMatchObject({
      id: "nm-highlight",
      subject: "Subject Highlight",
      opacity: 0.5,
    });
    // pdf.js rewrites every quad to TL, TR, BL, BR whatever order the file uses.
    expect(byId.get(ids.underline)).toMatchObject({
      quadPoints: [10, 30, 110, 30, 10, 10, 110, 10],
    });
    expect(byId.get(ids.squiggly)).toMatchObject({
      quadPoints: [10, 90, 110, 90, 10, 70, 110, 70],
    });
    expect(byId.get(ids.circle)).toMatchObject({
      fillColor: "#00FF00",
      strokeWidth: 4,
      dash: [5, 2],
      locked: true,
    });
    expect(byId.get(ids.polygon)).toMatchObject({
      fillColor: "#0000FF",
      vertices: [
        { x: 200, y: 100 },
        { x: 300, y: 100 },
        { x: 250, y: 200 },
      ],
    });
    expect(byId.get(ids.line)).toMatchObject({
      start: { x: 10, y: 300 },
      end: { x: 100, y: 400 },
      lineStart: "Circle",
      lineEnd: "OpenArrow",
      strokeWidth: 3,
    });
    expect(byId.get(ids.ink)).toMatchObject({
      opacity: 0.75,
      strokeWidth: 2,
      strokes: [
        [
          { x: 10, y: 600 },
          { x: 50, y: 650 },
        ],
        [
          { x: 60, y: 610 },
          { x: 100, y: 700 },
        ],
      ],
    });
    expect(byId.get(ids.freetext)).toMatchObject({
      text: "FreeText contents",
      font: { family: "Courier", size: 14, bold: true, italic: false },
      textColor: "#0000FF",
      align: "center",
    });
    expect(byId.get(ids.note)).toMatchObject({
      icon: "Help",
      status: "accepted",
      replies: [
        { id: "nm-reply", contents: "First reply" },
        { id: "nm-reply-2", contents: "Nested reply" },
      ],
    });
    expect(byId.get(ids.square)).toMatchObject({ id: "nm-gen3", sourceId: "24R3" });
    expect(result.importedIds).toContain(ids.popup);
    for (const skipped of [ids.stamp, ids.link, ids.marked]) {
      expect(result.importedIds).not.toContain(skipped);
    }
    // AP3.6: the caret is imported now.
    expect(result.importedIds).toContain(ids.caret);
  });

  it("imports the widgets and values of an encrypted synthetic form", async () => {
    const { bytes } = await buildFormPdf("secret");
    const result = importPageAnnotations(await pdfJsItems(bytes, "secret"), "page-1", page);
    expect(result.widgets.map((w) => [w.name, w.type])).toEqual([
      ["person.name", "text"],
      ["notes", "text"],
      ["agree", "checkbox"],
      ["optOut", "checkbox"],
      ["choice", "radio"],
      ["choice", "radio"],
      ["country", "combobox"],
      ["languages", "listbox"],
      ["signature", "signature"],
    ]);
    expect(result.widgets[0]).toMatchObject({ maxLength: 20, required: true });
    expect(result.widgets[1]).toMatchObject({ multiline: true, readOnly: true });
    expect(result.widgets[6]).toMatchObject({ editable: true, options: ["DE", "AT", "CH"] });
    expect(result.widgets[7]).toMatchObject({ multiSelect: true });
    expect(result.formValues).toEqual({
      "person.name": "Jane Example",
      notes: "first\nsecond",
      agree: true,
      optOut: false,
      choice: "B",
      country: "AT",
      languages: ["en", "fr"],
    });
  });

  it("imports the annotations of the annotated sample", async () => {
    const bytes = new Uint8Array(readFileSync("samples/documents/annotated.pdf"));
    const result = importPageAnnotations(
      await pdfJsItems(bytes),
      "page-1",
      page,
      await readAnnotationExtras(bytes),
    );
    expect(result.annotations.map((a) => a.type)).toEqual([
      "square",
      "ink",
      "note",
      "highlight",
      "freetext",
      "line",
    ]);
    const note = result.annotations[2];
    expect(note.replies).toHaveLength(1);
    expect(result.importedIds).toHaveLength(7);
  });

  it("imports the widgets of the form sample", async () => {
    const bytes = new Uint8Array(readFileSync("samples/documents/form.pdf"));
    const result = importPageAnnotations(await pdfJsItems(bytes), "page-1", page);
    expect(result.widgets.map((w) => w.type)).toEqual([
      "text",
      "text",
      "combobox",
      "checkbox",
      "radio",
      "radio",
      "text",
    ]);
    expect(result.formValues).toMatchObject({ terms: false, plan: "" });
  });
});

describe("readAnnotationExtras", () => {
  it("reads entries pdf.js does not report, keyed by pdf.js id", async () => {
    const { bytes, ids } = await buildAnnotatedPdf();
    const extras = await readAnnotationExtras(bytes);
    expect(extras.get(ids.circle)).toEqual({
      name: "nm-circle",
      subject: "Subject Circle",
      interiorColor: "#00FF00",
      borderWidth: 4,
      subtype: "Circle",
    });
    expect(extras.get(ids.highlight)).toMatchObject({ opacity: 0.5 });
    expect(extras.get(ids.note)).toMatchObject({ icon: "Help" });
    expect(extras.get(ids.freetext)).toMatchObject({
      align: 1,
      defaultAppearance: "/Cour 14 Tf 0 0 1 rg 1 0 0 RG",
      defaultStyle: expect.stringContaining("Courier"),
    });
    expect(extras.get(ids.square)).toMatchObject({ name: "nm-gen3" });
  });

  it("reads gray, CMYK and empty interior colours and /Border widths; skips direct dictionaries", async () => {
    const document = await PDFDocument.create();
    const pdfPage = document.addPage([100, 100]);
    document.addPage([100, 100]);
    const { context } = document;
    const gray = context.register(
      context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [0, 0, 1, 1],
        IC: [0.5],
        Border: [0, 0, 3],
      }),
    );
    const cmyk = context.register(
      context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [0, 0, 1, 1],
        IC: [0, 1, 1, 0],
        BS: { S: "S" },
      }),
    );
    const none = context.register(
      context.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 1, 1], IC: [], Border: [0, 0] }),
    );
    const odd = context.register(
      context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [0, 0, 1, 1],
        IC: [1, 0],
        NM: PDFName.of("x"),
      }),
    );
    const notADict = context.register(PDFString.of("junk"));
    const direct = context.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 1, 1] });
    pdfPage.node.set(PDFName.of("Annots"), context.obj([gray, cmyk, none, odd, notADict, direct]));
    const extras = await readAnnotationExtras(await document.save());
    expect([...extras.values()]).toEqual([
      { interiorColor: "#808080", borderWidth: 3, subtype: "Square" },
      { interiorColor: "#FF0000", subtype: "Square" },
      { interiorColor: null, subtype: "Square" },
      { subtype: "Square" },
    ]);
  });

  it("decrypts encrypted files with the password", async () => {
    const { bytes } = await buildFormPdf("secret");
    const extras = await readAnnotationExtras(bytes, "secret");
    expect(extras.size).toBe(10);
  });
});
