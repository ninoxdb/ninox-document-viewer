/**
 * Synthetic PDFs for the data-safety and structural-save tests (spec-hardening D-3 … D-6): an
 * owner-password-only encrypted file, a signed signature widget, foreign annotation detail,
 * direct-object annotations, Acrobat-style notes and form fields with hand-made appearances.
 * Every appearance stream carries a `%` comment marker so tests can tell whether the original
 * stream survived an export.
 */
import { PDFDocument, PDFName, PDFRef, PDFString, type PDFDict } from "@cantoo/pdf-lib";

/** Owner password of {@link buildOwnerEncryptedPdf}; fixture only, no use outside these tests. */
export const OWNER_ONLY_PASSWORD = "owner-only-fixture";

/** `/NM` of the square annotation every builder that adds one uses. */
export const SQUARE_NM = "fixture-square";

type Put = (entries: Record<string, unknown>) => { ref: PDFRef; dict: PDFDict };

/** A blank document with `pageCount` 600×800 pages. */
async function blank(pageCount: number): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) doc.addPage([600, 800]);
  return doc;
}

/** Registers an annotation dictionary and appends it to the `/Annots` of page `pageIndex`. */
function putter(doc: PDFDocument, pageIndex = 0): Put {
  return (entries) => {
    const dict = doc.context.obj({ Type: "Annot", F: 4, ...entries }) as PDFDict;
    const ref = doc.context.register(dict);
    doc.getPage(pageIndex).node.addAnnot(ref);
    return { ref, dict };
  };
}

/**
 * A form XObject appearance stream whose content ends with `% <marker>`.
 *
 * @param doc - Document to register the stream in.
 * @param marker - Text after the `%`, unique per stream.
 * @param size - Width and height of the `/BBox`.
 * @returns The stream reference.
 */
export function markedAppearance(
  doc: PDFDocument,
  marker: string,
  [width, height]: [number, number] = [100, 100],
): PDFRef {
  const content = `0 0 1 RG 2 w 1 1 ${width - 2} ${height - 2} re S\n% ${marker}\n`;
  return doc.context.register(
    doc.context.stream(content, {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, width, height],
    }),
  );
}

/** A square with `/NM` {@link SQUARE_NM} and an appearance stream. */
function square(doc: PDFDocument, put: Put, extra: Record<string, unknown> = {}) {
  return put({
    Subtype: "Square",
    Rect: [50, 600, 150, 700],
    C: [1, 0, 0],
    T: PDFString.of("Embedded Author"),
    NM: PDFString.of(SQUARE_NM),
    Subj: PDFString.of("Fixture subject"),
    AP: doc.context.obj({ N: markedAppearance(doc, "square-ap") }),
    ...extra,
  });
}

/** Adds a signed signature widget (field and widget merged, `/V` set) to page 0. */
function addSignedWidget(doc: PDFDocument): void {
  const { context } = doc;
  const widget = context.register(
    context.obj({
      Type: "Annot",
      Subtype: "Widget",
      FT: "Sig",
      T: PDFString.of("approval"),
      Rect: [50, 50, 250, 100],
      F: 4,
      P: doc.getPage(0).ref,
      V: context.obj({ Type: "Sig", Name: PDFString.of("Example Signer") }),
    }),
  );
  doc.getPage(0).node.addAnnot(widget);
  doc.getForm().acroForm.addField(widget);
}

/**
 * A PDF encrypted with an owner password only (empty user password): readers open it without a
 * prompt. Page 0 has the square {@link SQUARE_NM} (with `/Subj`).
 *
 * @param options.signed - Also add a signed signature widget.
 * @param options.pageCount - Number of pages (default 2).
 * @returns The PDF bytes.
 */
export async function buildOwnerEncryptedPdf({
  signed = false,
  pageCount = 2,
}: { signed?: boolean; pageCount?: number } = {}): Promise<Uint8Array> {
  const doc = await blank(pageCount);
  square(doc, putter(doc));
  if (signed) addSignedWidget(doc);
  doc.encrypt({ userPassword: "", ownerPassword: OWNER_ONLY_PASSWORD });
  // Object streams on: @cantoo/pdf-lib leaves strings unencrypted without them (see buildPdf/protect).
  return doc.save();
}

/**
 * A PDF with a signed signature widget on page 0 and no other annotation (in particular no
 * direct-object one, so structural save is not disabled for another reason).
 *
 * @param pageCount - Number of pages.
 * @returns The PDF bytes.
 */
export async function buildSignedWidgetPdf(pageCount = 2): Promise<Uint8Array> {
  const doc = await blank(pageCount);
  addSignedWidget(doc);
  return doc.save({ useObjectStreams: false });
}

/**
 * Two pages; page 0 has two squares by "Embedded Author" (`/NM` `other-1`, `other-2`), each with
 * an appearance stream the writer can reproduce. Page 1 is empty.
 *
 * @returns The PDF bytes.
 */
export async function buildTwoSquaresPdf(): Promise<Uint8Array> {
  const doc = await blank(2);
  const put = putter(doc);
  for (const [i, nm] of ["other-1", "other-2"].entries()) {
    put({
      Subtype: "Square",
      Rect: [50 + i * 150, 600, 150 + i * 150, 700],
      C: [1, 0, 0],
      T: PDFString.of("Embedded Author"),
      NM: PDFString.of(nm),
      AP: doc.context.obj({ N: markedAppearance(doc, `${nm}-ap`) }),
    });
  }
  return doc.save({ useObjectStreams: false });
}

/**
 * A PDF whose page 0 has a square listed as a direct dictionary in `/Annots` (no object
 * reference, so its pdf.js id is not `"<n>R"`).
 *
 * @param pageCount - Number of pages.
 * @returns The PDF bytes.
 */
export async function buildDirectAnnotationPdf(pageCount = 1): Promise<Uint8Array> {
  const doc = await blank(pageCount);
  const direct = doc.context.obj({
    Type: "Annot",
    Subtype: "Square",
    Rect: [300, 300, 400, 400],
    C: [0, 0, 1],
    F: 4,
    T: PDFString.of("Direct Author"),
  });
  doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([direct]));
  return doc.save({ useObjectStreams: false });
}

/** Markers of {@link buildForeignAnnotationPdf}'s appearance streams. */
export const FOREIGN_MARKERS = {
  root: "foreign-cloud-ap",
  reply: "foreign-reply-ap",
  popup: "foreign-popup-ap",
} as const;

/** `/NM` values of {@link buildForeignAnnotationPdf}. */
export const FOREIGN_NM = { root: "foreign-cloud", reply: "foreign-reply" } as const;

/**
 * A PDF whose page 0 has a cloud-border square (`/BE /S /C`, which the writer cannot draw) with
 * an `/AP`, a popup and a reply (`/IRT`) that has its own appearance stream.
 *
 * @param options.pageCount - Number of pages (default 2; page 1 stays empty).
 * @param options.withAppearance - Give the cloud square an `/AP` (default true).
 * @returns The PDF bytes.
 */
export async function buildForeignAnnotationPdf({
  pageCount = 2,
  withAppearance = true,
}: { pageCount?: number; withAppearance?: boolean } = {}): Promise<Uint8Array> {
  const doc = await blank(pageCount);
  const put = putter(doc);
  const root = put({
    Subtype: "Square",
    Rect: [100, 500, 300, 650],
    C: [1, 0, 0],
    BE: doc.context.obj({ S: "C", I: 1 }),
    T: PDFString.of("Embedded Author"),
    NM: PDFString.of(FOREIGN_NM.root),
    Contents: PDFString.of("Cloud comment"),
    ...(withAppearance
      ? { AP: doc.context.obj({ N: markedAppearance(doc, FOREIGN_MARKERS.root, [200, 150]) }) }
      : {}),
  });
  const popup = put({
    Subtype: "Popup",
    Rect: [320, 500, 500, 650],
    Parent: root.ref,
    Open: false,
  });
  root.dict.set(PDFName.of("Popup"), popup.ref);
  if (withAppearance) {
    put({
      Subtype: "Text",
      Rect: [100, 500, 120, 520],
      IRT: root.ref,
      T: PDFString.of("Replier"),
      NM: PDFString.of(FOREIGN_NM.reply),
      Contents: PDFString.of("Reply text"),
      Name: "Comment",
      AP: doc.context.obj({ N: markedAppearance(doc, FOREIGN_MARKERS.reply, [20, 20]) }),
    });
  }
  return doc.save({ useObjectStreams: false });
}

/** Values of {@link buildAcrobatNotesPdf}'s pass-through keys. */
export const ACROBAT = {
  noteNm: "acrobat-note",
  squareNm: "acrobat-square",
  freeTextNm: "acrobat-freetext",
  richText:
    '<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml" xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/" xfa:APIVersion="Acrobat:23.0.0" xfa:spec="2.0.2"><p><b>Bold</b> note</p></body>',
  rectDifferences: [5, 5, 5, 5],
  intent: "FreeTextTypeWriter",
} as const;

/**
 * Annotations as Acrobat writes them, each with an `/AP`: a note with `/RC`, a `/Popup` and the
 * flags Print|NoZoom|NoRotate; a square with `/RD`; a free text with `/IT /FreeTextTypeWriter`.
 *
 * @returns The PDF bytes.
 */
export async function buildAcrobatNotesPdf(): Promise<Uint8Array> {
  const doc = await blank(1);
  const put = putter(doc);
  const note = put({
    Subtype: "Text",
    Rect: [50, 700, 70, 720],
    F: 4 | 8 | 16,
    C: [1, 1, 0],
    Name: "Comment",
    T: PDFString.of("Acrobat User"),
    NM: PDFString.of(ACROBAT.noteNm),
    Contents: PDFString.of("Bold note"),
    RC: PDFString.of(ACROBAT.richText),
    AP: doc.context.obj({ N: markedAppearance(doc, "note-ap", [20, 20]) }),
  });
  const popup = put({
    Subtype: "Popup",
    Rect: [80, 600, 280, 720],
    Parent: note.ref,
    Open: false,
  });
  note.dict.set(PDFName.of("Popup"), popup.ref);
  put({
    Subtype: "Square",
    Rect: [100, 400, 220, 500],
    C: [1, 0, 0],
    T: PDFString.of("Acrobat User"),
    NM: PDFString.of(ACROBAT.squareNm),
    RD: [...ACROBAT.rectDifferences],
    AP: doc.context.obj({ N: markedAppearance(doc, "rd-square-ap", [120, 100]) }),
  });
  put({
    Subtype: "FreeText",
    Rect: [100, 200, 300, 240],
    T: PDFString.of("Acrobat User"),
    NM: PDFString.of(ACROBAT.freeTextNm),
    Contents: PDFString.of("Typed text"),
    DA: PDFString.of("0 0 0 rg /Helv 12 Tf"),
    IT: PDFName.of(ACROBAT.intent),
    AP: doc.context.obj({ N: markedAppearance(doc, "freetext-ap", [200, 40]) }),
  });
  return doc.save({ useObjectStreams: false });
}

/** Field names and appearance markers of {@link buildFormFidelityPdf}. */
export const FORM_FIDELITY = {
  amount: { name: "amount", value: "1234.5", marker: "amount-original-ap" },
  code: { name: "code", value: "AB12CD", marker: "comb-original-ap" },
  agree: { name: "agree", onValue: "Ja", marker: "agree-ja-original-ap" },
  note: { name: "note", value: "before", marker: "note-original-ap" },
} as const;

/**
 * A form whose fields carry hand-made appearances (marked) that pdf-lib would not reproduce:
 * - `amount`: text field with an `AFNumber_Format` keystroke/format action, value `1234.5`;
 * - `code`: comb text field (`/MaxLen 6`), value `AB12CD`;
 * - `agree`: check box with the export value `Ja`, checked;
 * - `note`: plain text field, value `before` (the field tests change).
 *
 * @returns The PDF bytes and the pdf.js id (`"<n>R"`) of each field's widget.
 */
export async function buildFormFidelityPdf(): Promise<{
  bytes: Uint8Array;
  widgetIds: Record<string, string>;
}> {
  const doc = await blank(1);
  const page = doc.getPage(0);
  const form = doc.getForm();
  const { amount, code, agree, note } = FORM_FIDELITY;

  const amountField = form.createTextField(amount.name);
  amountField.setText(amount.value);
  amountField.addToPage(page, { x: 50, y: 700, width: 200, height: 24 });
  amountField.acroField.dict.set(
    PDFName.of("AA"),
    doc.context.obj({
      F: doc.context.obj({
        S: "JavaScript",
        JS: PDFString.of('AFNumber_Format(2, 0, 0, 0, "\\u20AC", true);'),
      }),
      K: doc.context.obj({
        S: "JavaScript",
        JS: PDFString.of('AFNumber_Keystroke(2, 0, 0, 0, "\\u20AC", true);'),
      }),
    }),
  );

  const codeField = form.createTextField(code.name);
  codeField.setMaxLength(6);
  codeField.enableCombing();
  codeField.setText(code.value);
  codeField.addToPage(page, { x: 50, y: 650, width: 180, height: 24 });

  const agreeField = form.createCheckBox(agree.name);
  agreeField.addToPage(page, { x: 50, y: 600, width: 20, height: 20 });

  const noteField = form.createTextField(note.name);
  noteField.setText(note.value);
  noteField.addToPage(page, { x: 50, y: 550, width: 200, height: 24 });

  // Hand-made appearances replace pdf-lib's generated ones.
  const setNormal = (name: string, marker: string, size: [number, number]) => {
    const widget = form.getField(name).acroField.getWidgets()[0];
    widget.dict.set(PDFName.of("AP"), doc.context.obj({ N: markedAppearance(doc, marker, size) }));
  };
  setNormal(amount.name, amount.marker, [200, 24]);
  setNormal(code.name, code.marker, [180, 24]);
  setNormal(note.name, note.marker, [200, 24]);
  const agreeWidget = agreeField.acroField.getWidgets()[0];
  agreeWidget.dict.set(
    PDFName.of("AP"),
    doc.context.obj({
      N: doc.context.obj({
        [agree.onValue]: markedAppearance(doc, agree.marker, [20, 20]),
        Off: markedAppearance(doc, "agree-off-original-ap", [20, 20]),
      }),
    }),
  );
  agreeWidget.dict.set(PDFName.of("AS"), PDFName.of(agree.onValue));
  agreeField.acroField.dict.set(PDFName.of("V"), PDFName.of(agree.onValue));

  const widgetIds = Object.fromEntries(
    [amount.name, code.name, agree.name, note.name].map((name) => {
      const ref = doc
        .getPage(0)
        .node.Annots()!
        .asArray()
        .find((entry) => {
          const dict = doc.context.lookup(entry);
          return dict === form.getField(name).acroField.getWidgets()[0].dict;
        });
      if (!(ref instanceof PDFRef)) throw new Error(`No widget reference for ${name}`);
      return [
        name,
        ref.generationNumber === 0
          ? `${ref.objectNumber}R`
          : `${ref.objectNumber}R${ref.generationNumber}`,
      ];
    }),
  );
  const bytes = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
  return { bytes, widgetIds };
}

/**
 * A valid one-page PDF padded with an unreferenced stream to just over `megabytes` MB
 * (1 MB = 1024 × 1024 bytes).
 *
 * @param megabytes - Minimum size.
 * @returns The PDF bytes.
 */
export async function buildLargePdf(megabytes: number): Promise<Uint8Array> {
  const doc = await blank(1);
  doc.context.register(doc.context.stream(new Uint8Array(megabytes * 1024 * 1024 + 1024), {}));
  return doc.save({ useObjectStreams: false });
}
