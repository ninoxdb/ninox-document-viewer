/**
 * Builds the synthetic documents the Playwright suite opens. Everything is generated from code,
 * so the fixtures contain no real data. Called once per run from `tests/e2e/global-setup.ts`;
 * output goes to `tests/fixtures/generated/` (gitignored).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "@cantoo/pdf-lib";
import { buildDwgHeader, buildDxf } from "../dxf";
import { buildLayeredPdf } from "../layeredPdf";
import { SAMPLE_MARKDOWN, SAMPLE_PYTHON } from "../text/factories";

/** Folder the generated fixtures are written to. */
export const GENERATED_DIR = resolve(import.meta.dirname, "../generated");

/** Fixed dates keep the generated files byte-stable between runs. */
const FIXED_DATE = new Date("2026-01-01T00:00:00Z");
const PDF_DATE = "D:20260101000000Z";

/** Words the search spec looks for; each line is drawn on the page with the same index. */
export const TEXT_PDF_LINES: readonly (readonly string[])[] = [
  [
    "Synthetic Report Page One",
    "Highlight this sentence please",
    "The zebra crossing is on page one.",
  ],
  ["Synthetic Report Page Two", "Another zebra appears on page two.", "Only here: quokka."],
  [
    "Synthetic Report Page Three",
    "The last zebra lives on page three.",
    "End of the synthetic report.",
  ],
];

/** Name of the embedded file in {@link buildAttachmentPdf}. */
export const ATTACHMENT_NAME = "synthetic-notes.txt";
/** Content of the embedded file in {@link buildAttachmentPdf}. */
export const ATTACHMENT_CONTENT = "Synthetic attachment content for the e2e suite.\n";
/** Outline titles of {@link buildAttachmentPdf}, one per page. */
export const OUTLINE_TITLES = ["Chapter Alpha", "Chapter Beta", "Chapter Gamma"] as const;

/** Field names of {@link buildFormPdf}. */
export const FORM_FIELDS = {
  text: "applicant_name",
  checkbox: "accept_terms",
  radio: "delivery",
  radioOptions: ["Standard", "Express"],
  combo: "country",
  comboOptions: ["Austria", "Germany", "Switzerland"],
  list: "interests",
  listOptions: ["Books", "Music", "Sports"],
  signature: "applicant_signature",
} as const;

/** Contents of the annotations in {@link buildAnnotatedPdf}. */
export const ANNOTATION_TEXTS = {
  highlight: "Highlighted synthetic text",
  note: "Synthetic sticky note",
  reply: "Synthetic reply to the note",
  freetext: "Synthetic free text",
  square: "Synthetic rectangle",
  ink: "Synthetic ink drawing",
} as const;

/** Contents of the annotations in {@link buildXfdf}. */
export const XFDF_TEXTS = {
  square: "Square from XFDF",
  note: "Note from XFDF",
  reply: "Reply from XFDF",
  freetext: "Free text from XFDF",
} as const;

/** Size of {@link buildPng}. */
export const PNG_SIZE = { width: 320, height: 200 } as const;

function newDocument(title: string): Promise<PDFDocument> {
  return PDFDocument.create().then((doc) => {
    doc.setTitle(title);
    doc.setAuthor("NinoxDocumentViewer e2e generator");
    doc.setProducer("NinoxDocumentViewer e2e generator");
    doc.setCreator("NinoxDocumentViewer e2e generator");
    doc.setCreationDate(FIXED_DATE);
    doc.setModificationDate(FIXED_DATE);
    return doc;
  });
}

function drawLines(page: PDFPage, font: PDFFont, lines: readonly string[]): void {
  lines.forEach((line, i) => {
    page.drawText(line, {
      x: 72,
      y: 760 - i * 48,
      size: i === 0 ? 22 : 18,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
  });
}

/** Three-page text PDF with the words of {@link TEXT_PDF_LINES}. */
export async function buildTextPdf(): Promise<Uint8Array> {
  const doc = await newDocument("Synthetic text document");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of TEXT_PDF_LINES) drawLines(doc.addPage([595.28, 841.89]), font, lines);
  return doc.save({ useObjectStreams: false });
}

function str(text: string): PDFString {
  return PDFString.of(text);
}

function addAnnotation(doc: PDFDocument, page: PDFPage, entries: Record<string, unknown>): PDFRef {
  const dict = doc.context.obj({
    Type: "Annot",
    P: page.ref,
    M: str(PDF_DATE),
    F: 4,
    ...entries,
  } as never);
  const ref = doc.context.register(dict);
  page.node.addAnnot(ref);
  return ref;
}

/** One page with a highlight, ink, square, sticky note with a reply, and free text. */
export async function buildAnnotatedPdf(): Promise<Uint8Array> {
  const doc = await newDocument("Synthetic annotated document");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595.28, 841.89]);
  drawLines(page, font, [
    "Synthetic Annotated Page",
    "Highlighted synthetic text",
    "Plain body text below.",
  ]);
  const author = str("Synthetic Author");

  // The highlight covers the second line (baseline 712, size 18).
  addAnnotation(doc, page, {
    Subtype: "Highlight",
    NM: str("e2e-highlight"),
    Rect: [70, 706, 320, 730],
    QuadPoints: [70, 730, 320, 730, 70, 706, 320, 706],
    C: [1, 0.9, 0.2],
    T: author,
    Contents: str(ANNOTATION_TEXTS.highlight),
  });
  addAnnotation(doc, page, {
    Subtype: "Ink",
    NM: str("e2e-ink"),
    Rect: [100, 400, 260, 500],
    InkList: [[100, 400, 140, 480, 180, 420, 220, 490, 260, 410]],
    C: [0.15, 0.39, 0.92],
    BS: { W: 2 },
    T: author,
    Contents: str(ANNOTATION_TEXTS.ink),
  });
  addAnnotation(doc, page, {
    Subtype: "Square",
    NM: str("e2e-square"),
    Rect: [320, 400, 480, 500],
    C: [0.89, 0.26, 0.2],
    BS: { W: 3 },
    T: author,
    Contents: str(ANNOTATION_TEXTS.square),
  });
  const note = addAnnotation(doc, page, {
    Subtype: "Text",
    NM: str("e2e-note"),
    Rect: [480, 600, 504, 624],
    Name: "Comment",
    C: [1, 0.76, 0.2],
    T: author,
    Contents: str(ANNOTATION_TEXTS.note),
  });
  addAnnotation(doc, page, {
    Subtype: "Text",
    NM: str("e2e-reply"),
    Rect: [480, 600, 504, 624],
    Name: "Comment",
    IRT: note,
    T: str("Synthetic Reviewer"),
    Contents: str(ANNOTATION_TEXTS.reply),
  });
  addAnnotation(doc, page, {
    Subtype: "FreeText",
    NM: str("e2e-freetext"),
    Rect: [72, 250, 320, 290],
    DA: str("/Helv 14 Tf 0 0 0 rg"),
    T: author,
    Contents: str(ANNOTATION_TEXTS.freetext),
  });
  return doc.save({ useObjectStreams: false });
}

/** One page with a text field, check box, radio group, combo box, list box and signature field. */
export async function buildFormPdf(): Promise<Uint8Array> {
  const doc = await newDocument("Synthetic form");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595.28, 841.89]);
  const labels = ["Name", "Accept terms", "Delivery", "Country", "Interests", "Signature"];
  labels.forEach((label, i) => page.drawText(label, { x: 72, y: 760 - i * 80, size: 12, font }));
  const form = doc.getForm();
  form
    .createTextField(FORM_FIELDS.text)
    .addToPage(page, { x: 200, y: 750, width: 220, height: 24 });
  form
    .createCheckBox(FORM_FIELDS.checkbox)
    .addToPage(page, { x: 200, y: 670, width: 18, height: 18 });
  const radio = form.createRadioGroup(FORM_FIELDS.radio);
  radio.addOptionToPage(FORM_FIELDS.radioOptions[0], page, {
    x: 200,
    y: 590,
    width: 18,
    height: 18,
  });
  radio.addOptionToPage(FORM_FIELDS.radioOptions[1], page, {
    x: 260,
    y: 590,
    width: 18,
    height: 18,
  });
  const combo = form.createDropdown(FORM_FIELDS.combo);
  combo.setOptions([...FORM_FIELDS.comboOptions]);
  combo.addToPage(page, { x: 200, y: 510, width: 180, height: 24 });
  const list = form.createOptionList(FORM_FIELDS.list);
  list.setOptions([...FORM_FIELDS.listOptions]);
  list.addToPage(page, { x: 200, y: 380, width: 180, height: 70 });
  form.updateFieldAppearances(font);

  // pdf-lib has no API for signature fields, so the merged field/widget dictionary is built by hand.
  const signature = doc.context.register(
    doc.context.obj({
      Type: "Annot",
      Subtype: "Widget",
      FT: "Sig",
      T: str(FORM_FIELDS.signature),
      Rect: [200, 300, 420, 350],
      F: 4,
      P: page.ref,
      MK: { BC: [0, 0, 0] },
    } as never),
  );
  page.node.addAnnot(signature);
  form.acroForm.addField(signature);
  return doc.save({ useObjectStreams: false });
}

/** Three pages with an outline entry per page and one embedded file. */
export async function buildAttachmentPdf(): Promise<Uint8Array> {
  const doc = await newDocument("Synthetic attachment document");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = OUTLINE_TITLES.map((title) => {
    const page = doc.addPage([595.28, 841.89]);
    drawLines(page, font, [title, "Body text of the synthetic chapter."]);
    return page;
  });
  await doc.attach(new TextEncoder().encode(ATTACHMENT_CONTENT), ATTACHMENT_NAME, {
    mimeType: "text/plain",
    description: "Synthetic notes",
    creationDate: FIXED_DATE,
    modificationDate: FIXED_DATE,
  });

  const outlinesRef = doc.context.nextRef();
  const itemRefs = pages.map(() => doc.context.nextRef());
  pages.forEach((page, i) => {
    const entries: Record<string, unknown> = {
      Title: PDFHexString.fromText(OUTLINE_TITLES[i]),
      Parent: outlinesRef,
      Dest: [page.ref, "XYZ", null, null, null],
    };
    if (i > 0) entries.Prev = itemRefs[i - 1];
    if (i < pages.length - 1) entries.Next = itemRefs[i + 1];
    doc.context.assign(itemRefs[i], doc.context.obj(entries as never));
  });
  doc.context.assign(
    outlinesRef,
    doc.context.obj({
      Type: "Outlines",
      First: itemRefs[0],
      Last: itemRefs[itemRefs.length - 1],
      Count: PDFNumber.of(itemRefs.length),
    } as never),
  );
  doc.catalog.set(PDFName.of("Outlines"), outlinesRef);
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
  return doc.save({ useObjectStreams: false });
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

/** An RGB gradient with a dark square in the middle. */
export function buildPng(width: number = PNG_SIZE.width, height: number = PNG_SIZE.height): Buffer {
  const rowLength = 1 + width * 3;
  const raw = Buffer.alloc(rowLength * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowLength] = 0;
    for (let x = 0; x < width; x++) {
      const inSquare = Math.abs(x - width / 2) < 30 && Math.abs(y - height / 2) < 30;
      const rgbValue = inSquare
        ? [30, 30, 30]
        : [Math.round((x / width) * 255), Math.round((y / height) * 255), 180];
      raw.set(rgbValue, y * rowLength + 1 + x * 3);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** XFDF as stored by the host, for {@link buildTextPdf}: a square, a note with a reply, and free text. */
export function buildXfdf(): string {
  const common = `title="XFDF Author" date="${PDF_DATE}" creationdate="${PDF_DATE}" flags="print"`;
  return (
    `<?xml version="1.0" encoding="UTF-8" ?>` +
    `<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">` +
    `<pdf-info version="2" import-version="4" />` +
    `<fields />` +
    `<annots>` +
    `<square page="0" rect="300,300,450,400" color="#E44234" width="2" name="xf-square" subject="Rectangle" ${common}>` +
    `<contents>${XFDF_TEXTS.square}</contents></square>` +
    `<text page="0" rect="500,500,524,524" color="#FFC233" icon="Comment" name="xf-note" subject="Note" ${common}>` +
    `<contents>${XFDF_TEXTS.note}</contents></text>` +
    `<text page="0" rect="500,500,524,524" inreplyto="xf-note" name="xf-reply" subject="Comment" ${common}>` +
    `<contents>${XFDF_TEXTS.reply}</contents></text>` +
    `<freetext page="1" rect="72,300,320,340" color="#000000" width="0" name="xf-freetext" subject="Free Text" TextColor="#1F2937" ${common}>` +
    `<contents>${XFDF_TEXTS.freetext}</contents>` +
    `<defaultappearance>0 0 0 rg /Helvetica 14 Tf</defaultappearance></freetext>` +
    `</annots>` +
    `</xfdf>`
  );
}

/** Synthetic fixtures by file name. */
/** Layers of `layers.pdf`: a red square on the left (shown) and a blue one on the right (hidden). */
export const LAYERS = {
  shown: { name: "Grid", color: [1, 0, 0], rect: [20, 20, 100, 100] },
  hidden: { name: "Labels", color: [0, 0, 1], rect: [180, 20, 100, 100], hidden: true },
} as const;

/** Page size of `layers.pdf` in points. */
export const LAYERS_PAGE_SIZE = [300, 200] as const;

export const FIXTURE_FILES = {
  text: "text.pdf",
  annotated: "annotated.pdf",
  form: "form.pdf",
  attachment: "attachment.pdf",
  layers: "layers.pdf",
  dxf: "drawing.dxf",
  dwg: "drawing.dwg",
  image: "image.png",
  xfdf: "text.xfdf",
  markdown: "notes.md",
  code: "example.py",
  unsupported: "unsupported.xyz",
} as const;

/** Writes every fixture into {@link GENERATED_DIR}. */
export async function generateFixtures(): Promise<void> {
  mkdirSync(GENERATED_DIR, { recursive: true });
  const files: Record<string, Uint8Array | string> = {
    [FIXTURE_FILES.text]: await buildTextPdf(),
    [FIXTURE_FILES.annotated]: await buildAnnotatedPdf(),
    [FIXTURE_FILES.form]: await buildFormPdf(),
    [FIXTURE_FILES.attachment]: await buildAttachmentPdf(),
    [FIXTURE_FILES.layers]: (
      await buildLayeredPdf({
        size: [...LAYERS_PAGE_SIZE],
        layers: [
          { ...LAYERS.shown, color: [...LAYERS.shown.color], rect: [...LAYERS.shown.rect] },
          { ...LAYERS.hidden, color: [...LAYERS.hidden.color], rect: [...LAYERS.hidden.rect] },
        ],
      })
    ).bytes,
    [FIXTURE_FILES.dxf]: buildDxf(),
    [FIXTURE_FILES.dwg]: buildDwgHeader(),
    [FIXTURE_FILES.image]: buildPng(),
    [FIXTURE_FILES.xfdf]: buildXfdf(),
    [FIXTURE_FILES.markdown]: SAMPLE_MARKDOWN,
    [FIXTURE_FILES.code]: SAMPLE_PYTHON,
    // Binary (NUL bytes), so the text viewer's UTF-8 fallback does not pick it up either.
    [FIXTURE_FILES.unsupported]: Uint8Array.of(0x00, 0x01, 0x02, 0x03, 0xfe, 0xff),
  };
  for (const [name, content] of Object.entries(files))
    writeFileSync(resolve(GENERATED_DIR, name), content);
}
