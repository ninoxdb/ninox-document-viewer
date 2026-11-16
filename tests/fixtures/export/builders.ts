import {
  degrees,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  rgb,
  StandardFonts,
  type PDFRef,
} from "@cantoo/pdf-lib";
import UPNG from "@cantoo/pdf-lib/upng";
import fontkit from "@pdf-lib/fontkit";
import type { LoadedSource } from "../../../src/lib/export/sources";
import { toSfnt } from "../../../src/lib/export/woff";
import type {
  Annotation,
  DocumentModel,
  FormWidget,
  PageRef,
  SourceFile,
} from "../../../src/lib/model/types";
import { makeAnnotation, makePage, makeWidget } from "../factories";
import { nodeFontProvider } from "./fonts";

/** Options for {@link buildSourcePdf}. */
export interface SourcePdfOptions {
  /** Page sizes; defaults to two A4 pages. */
  sizes?: [number, number][];
  /** `/Rotate` per page. */
  rotations?: number[];
  /** Draw a label with the non-embedded standard Helvetica (makes PDF/A validation fail). */
  standardFontText?: boolean;
  /** Draw a label with an embedded Noto font (keeps the source PDF/A friendly). */
  embeddedText?: boolean;
  /** Convert the result to this PDF/A level. */
  pdfa?: "1B" | "2B" | "3B";
}

/**
 * Builds a synthetic PDF with labelled pages ("Page 1", "Page 2", ...).
 *
 * @param options - Page sizes, rotations and text style.
 * @returns The PDF bytes.
 */
export async function buildSourcePdf(options: SourcePdfOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const sizes = options.sizes ?? [
    [595.28, 841.89],
    [595.28, 841.89],
  ];
  const font = options.standardFontText
    ? await doc.embedFont(StandardFonts.Helvetica)
    : options.embeddedText
      ? await doc.embedFont(await toSfnt(await nodeFontProvider().load("Helvetica", false, false)))
      : undefined;
  sizes.forEach((size, i) => {
    const page = doc.addPage(size);
    page.drawRectangle({ x: 20, y: 20, width: 40, height: 40, color: rgb(0.2, 0.4, 0.8) });
    if (font) page.drawText(`Page ${i + 1}`, { x: 72, y: size[1] - 72, size: 18, font });
    const rotation = options.rotations?.[i];
    if (rotation) page.setRotation(degrees(rotation));
  });
  if (options.pdfa) doc.convertToPDFA({ conformance: options.pdfa });
  return doc.save();
}

/** Ids of the objects {@link buildAnnotatedPdf} creates, in pdf.js notation. */
export interface AnnotatedPdf {
  bytes: Uint8Array;
  squareId: string;
  popupId: string;
  noteId: string;
  linkId: string;
}

/**
 * Builds a one-page PDF with a square annotation (with popup and appearance), a note without
 * appearance, and an internal link to page 2.
 *
 * @returns The PDF and the pdf.js ids of its annotations.
 */
export async function buildAnnotatedPdf(): Promise<AnnotatedPdf> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const second = doc.addPage([595.28, 841.89]);
  const { context } = doc;
  const ap = context.register(
    context.stream("1 0 0 RG 2 w 101 101 98 48 re S", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [100, 100, 200, 150],
    }),
  );
  const squareRef = context.nextRef();
  const popupRef = context.register(
    context.obj({ Type: "Annot", Subtype: "Popup", Rect: [200, 100, 300, 200], Parent: squareRef }),
  );
  context.assign(
    squareRef,
    context.obj({
      Type: "Annot",
      Subtype: "Square",
      Rect: [100, 100, 200, 150],
      C: [1, 0, 0],
      CA: 0.5,
      F: 4,
      AP: { N: ap },
      Popup: popupRef,
      Contents: PDFHexString.fromText("Original square"),
    }),
  );
  const noteRef = context.register(
    context.obj({
      Type: "Annot",
      Subtype: "Text",
      Rect: [300, 700, 320, 720],
      F: 2,
      Contents: PDFString.of("Source note"),
    }),
  );
  const linkRef = context.register(
    context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [50, 50, 150, 70],
      Dest: [second.ref, PDFName.of("Fit")],
    }),
  );
  page.node.set(PDFName.of("Annots"), context.obj([squareRef, popupRef, noteRef, linkRef]));
  return {
    bytes: await doc.save(),
    squareId: pdfjsId(squareRef),
    popupId: pdfjsId(popupRef),
    noteId: pdfjsId(noteRef),
    linkId: pdfjsId(linkRef),
  };
}

/** Ids of the form {@link buildFormPdf} creates. */
export interface FormPdf {
  bytes: Uint8Array;
  /** pdf.js widget ids by field name; the radio group has two. */
  widgetIds: Record<string, string[]>;
}

/**
 * Builds a one-page form with a text field, check box, radio group, list box and dropdown.
 *
 * @returns The PDF and the pdf.js ids of its widgets.
 */
export async function buildFormPdf(): Promise<FormPdf> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const form = doc.getForm();
  const text = form.createTextField("name");
  text.addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
  const check = form.createCheckBox("terms");
  check.addToPage(page, { x: 50, y: 650, width: 15, height: 15 });
  const radio = form.createRadioGroup("plan");
  radio.addOptionToPage("basic", page, { x: 50, y: 600, width: 15, height: 15 });
  radio.addOptionToPage("pro", page, { x: 100, y: 600, width: 15, height: 15 });
  const list = form.createOptionList("colors");
  list.setOptions(["red", "green", "blue"]);
  list.enableMultiselect();
  list.addToPage(page, { x: 50, y: 500, width: 100, height: 60 });
  const combo = form.createDropdown("country");
  combo.setOptions(["DE", "AT", "CH"]);
  combo.addToPage(page, { x: 50, y: 450, width: 100, height: 20 });
  const widgetIds: Record<string, string[]> = {};
  for (const field of form.getFields()) {
    widgetIds[field.getName()] = field.acroField
      .getWidgets()
      .map((w) => pdfjsId(context(doc).getObjectRef(w.dict) as PDFRef));
  }
  return { bytes: await doc.save(), widgetIds };
}

function context(doc: PDFDocument) {
  return doc.context;
}

/**
 * Formats a reference the way pdf.js names objects.
 *
 * @param ref - Object reference.
 * @returns e.g. `"12R"`, or `"12R3"` for generation 3.
 */
export function pdfjsId(ref: PDFRef): string {
  return ref.generationNumber === 0
    ? `${ref.objectNumber}R`
    : `${ref.objectNumber}R${ref.generationNumber}`;
}

/** A 2 × 2 RGBA PNG whose last pixel is half transparent. */
export const TINY_PNG = new Uint8Array(
  UPNG.encode(
    [Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 128]).buffer],
    2,
    2,
    0,
  ),
);

/**
 * Builds the header of a 1 × 1 baseline JPEG. pdf-lib and veraPDF only read the frame header,
 * so no entropy-coded data is needed.
 *
 * @param components - 1 (gray), 3 (YCbCr) or 4 (CMYK).
 * @returns JPEG bytes.
 */
export function tinyJpeg(components: 1 | 3 | 4): Uint8Array {
  const length = 8 + components * 3;
  const frame = [0xff, 0xc0, 0, length, 8, 0, 1, 0, 1, components];
  for (let i = 1; i <= components; i++) frame.push(i, 0x11, 0);
  return Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    16,
    0x4a,
    0x46,
    0x49,
    0x46,
    0,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    ...frame,
    0xff,
    0xd9,
  ]);
}

/**
 * One model annotation of every type, all on `pageId`.
 *
 * @param pageId - Model page id.
 * @returns Annotations covering every type, line ending and stamp kind.
 */
export function everyAnnotation(pageId: string): Annotation[] {
  const quad = [100, 720, 300, 720, 100, 700, 300, 700];
  const common = { pageId, author: "Test User", contents: "Comment text" };
  return [
    makeAnnotation({
      ...common,
      type: "highlight",
      rect: [100, 700, 300, 720],
      quadPoints: quad,
      color: "#FFE14D",
      opacity: 0.5,
    }),
    makeAnnotation({
      ...common,
      type: "underline",
      rect: [100, 670, 300, 690],
      quadPoints: shift(quad, -30),
    }),
    makeAnnotation({
      ...common,
      type: "strikeout",
      rect: [100, 640, 300, 660],
      quadPoints: shift(quad, -60),
    }),
    makeAnnotation({
      ...common,
      type: "squiggly",
      rect: [100, 610, 300, 630],
      quadPoints: shift(quad, -90),
    }),
    makeAnnotation({
      ...common,
      type: "ink",
      rect: [320, 600, 420, 700],
      strokes: [
        [
          { x: 330, y: 610 },
          { x: 370, y: 690 },
          { x: 410, y: 620 },
        ],
        [{ x: 400, y: 650 }],
      ],
      strokeWidth: 3,
      opacity: 0.8,
      status: "accepted",
      replies: [
        {
          id: "reply-1",
          author: "Reviewer",
          contents: "Looks good",
          createdAt: "2026-01-02T10:00:00.000Z",
        },
      ],
    }),
    ...(
      [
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
      ] as const
    ).map((ending, i) =>
      makeAnnotation({
        ...common,
        type: "line",
        rect: [40, 540 - i * 14, 260, 552 - i * 14],
        start: { x: 50, y: 546 - i * 14 },
        end: { x: 250, y: 546 - i * 14 },
        strokeWidth: 1.5,
        lineStart: ending,
        lineEnd: ending,
        dash: i % 2 === 0 ? [] : [4, 2],
        fillColor: i % 3 === 0 ? "#00AA00" : null,
      }),
    ),
    makeAnnotation({
      ...common,
      type: "square",
      rect: [300, 420, 400, 500],
      strokeWidth: 2,
      fillColor: "#CCE5FF",
      dash: [3, 3],
      opacity: 0.6,
    }),
    makeAnnotation({
      ...common,
      type: "circle",
      rect: [420, 420, 520, 500],
      strokeWidth: 2,
      fillColor: null,
      dash: [],
    }),
    makeAnnotation({
      ...common,
      type: "polygon",
      rect: [300, 300, 400, 400],
      vertices: [
        { x: 310, y: 310 },
        { x: 390, y: 320 },
        { x: 350, y: 390 },
      ],
      strokeWidth: 2,
      fillColor: "#FFDDDD",
      dash: [],
    }),
    makeAnnotation({
      ...common,
      type: "polyline",
      rect: [420, 300, 520, 400],
      vertices: [
        { x: 430, y: 310 },
        { x: 470, y: 390 },
        { x: 510, y: 320 },
      ],
      strokeWidth: 2,
      fillColor: null,
      dash: [5, 2],
    }),
    makeAnnotation({
      ...common,
      type: "freetext",
      rect: [40, 200, 280, 290],
      text: "Free text with wrapping that is long enough to need several lines.\nSecond paragraph: äöü ß €",
      font: { family: "Helvetica", size: 12, bold: false, italic: false },
      textColor: "#1F2937",
      align: "left",
      fillColor: "#FFFFCC",
      borderWidth: 1,
    }),
    makeAnnotation({
      ...common,
      type: "freetext",
      rect: [300, 200, 560, 290],
      text: "Centered serif bold italic",
      font: { family: "Times", size: 14, bold: true, italic: true },
      textColor: "#B91C1C",
      align: "center",
      fillColor: null,
      borderWidth: 0,
    }),
    makeAnnotation({
      ...common,
      type: "freetext",
      rect: [300, 150, 560, 190],
      text: "Mono italic right",
      font: { family: "Courier", size: 10, bold: false, italic: true },
      textColor: "#000000",
      align: "right",
      fillColor: null,
      borderWidth: 2,
    }),
    ...(["Comment", "Note", "Help", "Insert", "Key", "NewParagraph", "Paragraph"] as const).map(
      (icon, i) =>
        makeAnnotation({
          ...common,
          type: "note",
          rect: [40 + i * 30, 100, 60 + i * 30, 120],
          icon,
          color: "#FFD400",
        }),
    ),
    makeAnnotation({
      ...common,
      type: "stamp",
      rect: [300, 40, 420, 84],
      appearance: {
        kind: "text",
        label: "APPROVED",
        subLabel: "Test User, 01.01.2026 10:00",
        color: "#15803D",
      },
      isSignature: false,
      rotation: 0,
    }),
    makeAnnotation({
      ...common,
      type: "stamp",
      rect: [430, 30, 474, 150],
      appearance: { kind: "text", label: "DRAFT", color: "#1D4ED8" },
      isSignature: false,
      rotation: 90,
    }),
    makeAnnotation({
      ...common,
      type: "stamp",
      rect: [480, 40, 520, 80],
      appearance: {
        kind: "image",
        dataUrl: `data:image/png;base64,${btoa(String.fromCharCode(...TINY_PNG))}`,
      },
      isSignature: false,
      rotation: 15,
    }),
    makeAnnotation({
      ...common,
      type: "stamp",
      rect: [520, 100, 580, 130],
      appearance: {
        kind: "ink",
        strokes: [
          [
            { x: 0, y: 0.5 },
            { x: 0.3, y: 0.1 },
            { x: 0.6, y: 0.9 },
            { x: 1, y: 0.4 },
          ],
        ],
        color: "#1D4ED8",
        strokeWidth: 1.5,
        aspectRatio: 2,
      },
      isSignature: true,
      rotation: 0,
    }),
  ];
}

function shift(quad: number[], dy: number): number[] {
  return quad.map((v, i) => (i % 2 === 1 ? v + dy : v));
}

/**
 * One new model widget of every field type, all on `pageId`.
 *
 * @param pageId - Model page id.
 * @returns Widgets and matching form values.
 */
export function everyWidget(pageId: string): {
  fields: FormWidget[];
  values: DocumentModel["formValues"];
} {
  const fields = [
    makeWidget({
      pageId,
      name: "new.text",
      type: "text",
      rect: [320, 760, 560, 780],
      tooltip: "Your name",
      required: true,
      maxLength: 40,
      backgroundColor: "#F0F0F0",
    }),
    makeWidget({
      pageId,
      name: "new.notes",
      type: "text",
      rect: [320, 700, 560, 750],
      multiline: true,
      fontSize: 0,
    }),
    makeWidget({
      pageId,
      name: "new.check",
      type: "checkbox",
      rect: [320, 670, 336, 686],
      exportValue: "On",
    }),
    makeWidget({
      pageId,
      name: "new.radio",
      type: "radio",
      rect: [350, 670, 366, 686],
      exportValue: "a",
    }),
    makeWidget({
      pageId,
      name: "new.radio",
      type: "radio",
      rect: [380, 670, 396, 686],
      exportValue: "b",
    }),
    makeWidget({
      pageId,
      name: "new.list",
      type: "listbox",
      rect: [420, 600, 560, 680],
      options: ["One", "Two", "Three"],
      multiSelect: true,
    }),
    makeWidget({
      pageId,
      name: "new.combo",
      type: "combobox",
      rect: [420, 560, 560, 580],
      options: ["Alpha", "Beta"],
      editable: true,
      readOnly: true,
    }),
    makeWidget({
      pageId,
      name: "new.sign",
      type: "signature",
      rect: [420, 500, 560, 550],
      backgroundColor: "#FFFFFF",
    }),
  ];
  return {
    fields,
    values: {
      "new.text": "Jane Example",
      "new.notes": "Line one\nLine two",
      "new.check": true,
      "new.radio": "b",
      "new.list": ["One", "Three"],
      "new.combo": "Gamma",
    },
  };
}

/**
 * A model page backed by page `index` of source `key`.
 *
 * @param id - Model page id.
 * @param key - Source key.
 * @param index - Page index in the source.
 * @param overrides - Further page fields.
 * @returns The page.
 */
export function pdfPage(
  id: string,
  key: string,
  index: number,
  overrides: Partial<PageRef> = {},
): PageRef {
  return makePage({ id, source: { kind: "pdf", sourceKey: key, index }, ...overrides });
}

/**
 * A plain file source, e.g. an attachment.
 *
 * @param key - Registry key.
 * @param bytes - File bytes.
 * @param mimeType - MIME type.
 * @returns The source.
 */
export function fileSource(key: string, bytes: Uint8Array, mimeType: string): SourceFile {
  return { key, kind: "file", name: key, mimeType, bytes, importedIds: [] };
}

/**
 * Wraps a document as a loaded source for tests of single export steps.
 *
 * @param doc - Loaded document.
 * @param overrides - Key, primary flag, imported references or file data.
 * @returns The loaded source.
 */
export function loadedSource(
  doc: PDFDocument,
  overrides: Partial<LoadedSource> = {},
): LoadedSource {
  return {
    key: "main",
    file: {
      key: "main",
      kind: "pdf",
      name: "test.pdf",
      mimeType: "application/pdf",
      bytes: new Uint8Array(),
      importedIds: [],
    },
    doc,
    isPrimary: true,
    importedRefs: new Set(),
    ...overrides,
  };
}

/**
 * Builds a three-page PDF with a nested outline:
 * "One" → page 1 (open, child "One.a" → page 3), "Two" → page 2 via a GoTo action,
 * "Three" → named destination of page 3, "Closed" (closed, child "Closed.a" → page 2).
 *
 * @returns The PDF bytes.
 */
export async function buildOutlinedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pages = [doc.addPage([100, 100]), doc.addPage([100, 100]), doc.addPage([100, 100])];
  const { context } = doc;
  const root = context.nextRef();
  const refs = Array.from({ length: 6 }, () => context.nextRef());
  const [one, oneA, two, three, closed, closedA] = refs;
  const dest = (i: number) => [pages[i].ref, PDFName.of("Fit")];
  const item = (title: string, extra: Record<string, unknown>) =>
    context.obj({ Title: PDFString.of(title), ...extra } as never);
  context.assign(
    one,
    item("One", { Parent: root, Next: two, Dest: dest(0), First: oneA, Last: oneA, Count: 1 }),
  );
  context.assign(oneA, item("One.a", { Parent: one, Dest: dest(2) }));
  context.assign(
    two,
    item("Two", { Parent: root, Prev: one, Next: three, A: { S: "GoTo", D: dest(1) } }),
  );
  context.assign(
    three,
    item("Three", { Parent: root, Prev: two, Next: closed, Dest: PDFString.of("third") }),
  );
  context.assign(
    closed,
    item("Closed", { Parent: root, Prev: three, First: closedA, Last: closedA, Count: -1 }),
  );
  context.assign(closedA, item("Closed.a", { Parent: closed, Dest: dest(1) }));
  context.assign(root, context.obj({ Type: "Outlines", First: one, Last: closed, Count: 5 }));
  doc.catalog.set(PDFName.of("Outlines"), root);
  doc.catalog.set(
    PDFName.of("Names"),
    context.obj({ Dests: { Names: [PDFString.of("third"), dest(2)] } }),
  );
  return doc.save();
}
