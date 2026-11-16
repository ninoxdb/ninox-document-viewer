import { PDFDocument, PDFName, PDFString, StandardFonts, type PDFRef } from "@cantoo/pdf-lib";

/** Field names of {@link buildReopenedFormPdf}. */
export const REOPENED = {
  /** Text field whose `/DA` sits on the field dictionary only (pdf-lib style). */
  fieldDa: "customer",
  /** Text field with a `/DA` on the field and on its widget. */
  bothDa: "city",
  /** Text field nobody touches. */
  untouched: "untouched",
  /** Text field with `/DA` size 0 (auto) and no `/MK` on its widget (C7). */
  autoSize: "notes",
  /**
   * Acrobat-style radio group without `/Opt`: states are named by export value; `/DV` is the
   * selected value and `/TU` sits on the parent field only (C7).
   */
  radio: { name: "plan", values: ["basic", "pro"], selected: "basic", tooltip: "Choose a plan" },
  /** pdf-lib radio group: `/Opt` with index-based states `/0`, `/1`. */
  optRadio: { name: "size", values: ["S", "M"] },
  /** Size of every text field's `/DA` in the fixture. */
  fontSize: 10,
} as const;

/**
 * A one-page 600 × 800 form as a viewer would reopen it after an earlier save: every field is an
 * imported widget. See {@link REOPENED} for what each field exercises (spec-form-designer FD0).
 *
 * @returns The PDF bytes.
 */
export async function buildReopenedFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  const da = `/Helv ${REOPENED.fontSize} Tf 0 g`;

  const customer = form.createTextField(REOPENED.fieldDa);
  customer.addToPage(page, { x: 50, y: 700, width: 200, height: 20, font: helv });

  const city = form.createTextField(REOPENED.bothDa);
  city.addToPage(page, { x: 50, y: 650, width: 200, height: 20, font: helv });

  const untouched = form.createTextField(REOPENED.untouched);
  untouched.addToPage(page, { x: 50, y: 600, width: 200, height: 20, font: helv });
  untouched.setText("keep me");

  const notes = form.createTextField(REOPENED.autoSize);
  notes.addToPage(page, { x: 50, y: 550, width: 200, height: 20, font: helv });

  const size = form.createRadioGroup(REOPENED.optRadio.name);
  REOPENED.optRadio.values.forEach((value, i) =>
    size.addOptionToPage(value, page, { x: 50 + i * 40, y: 450, width: 12, height: 12 }),
  );

  form.updateFieldAppearances(helv);
  // pdf-lib's appearance pass rewrites /DA, so the holders are set afterwards.
  for (const field of [customer, city, untouched]) {
    field.acroField.setDefaultAppearance(da);
    for (const w of field.acroField.getWidgets()) w.dict.delete(PDFName.of("DA"));
  }
  notes.acroField.setDefaultAppearance("/Helv 0 Tf 0 g");
  for (const w of notes.acroField.getWidgets()) {
    w.dict.delete(PDFName.of("DA"));
    w.dict.delete(PDFName.of("MK"));
  }
  for (const w of city.acroField.getWidgets()) w.dict.set(PDFName.of("DA"), PDFString.of(da));
  addAcrobatRadio(doc, page.ref);
  const dr = doc.context.obj({ Font: { Helv: helv.ref } });
  form.acroForm.dict.set(PDFName.of("DR"), dr);
  return doc.save({ useObjectStreams: false });
}

/** Radio group with states named after the export values, no `/Opt`, the first one selected. */
function addAcrobatRadio(doc: PDFDocument, pageRef: PDFRef): void {
  const { context } = doc;
  const { name, values, selected, tooltip } = REOPENED.radio;
  const stream = (body: string) =>
    context.register(
      context.stream(body, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 12, 12] }),
    );
  const fieldRef = context.nextRef();
  const kids = values.map((value, i) => {
    const on = stream("0 g 3 3 6 6 re f");
    const off = stream("");
    const states = () => context.obj({ [value]: on, Off: off });
    return context.register(
      context.obj({
        Type: "Annot",
        Subtype: "Widget",
        Rect: [50 + i * 40, 500, 62 + i * 40, 512],
        Parent: fieldRef,
        P: pageRef,
        F: 4,
        MK: { BC: [0, 0, 0], BG: [1, 1, 1] },
        AS: value === selected ? value : "Off",
        AP: { N: states(), D: states() },
      } as never),
    );
  });
  context.assign(
    fieldRef,
    context.obj({
      FT: "Btn",
      // Radio (bit 16) + NoToggleToOff (bit 15).
      Ff: 49152,
      T: PDFString.of(name),
      V: PDFName.of(selected),
      DV: PDFName.of(selected),
      TU: PDFString.of(tooltip),
      Kids: kids,
    } as never),
  );
  const page = doc.getPage(0);
  for (const kid of kids) page.node.addAnnot(kid);
  doc.getForm().acroForm.addField(fieldRef);
}

/**
 * A read-only text field written by another tool (no viewer link): it must stay a text field on
 * import, not become a label (FD3).
 *
 * @returns The PDF bytes and the field name.
 */
export async function buildForeignReadOnlyTextPdf(): Promise<{ bytes: Uint8Array; name: string }> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const field = doc.getForm().createTextField("Foreign note");
  field.setText("Printed by another tool");
  field.enableReadOnly();
  field.addToPage(page, { x: 50, y: 700, width: 200, height: 20, borderWidth: 0 });
  return { bytes: await doc.save({ useObjectStreams: false }), name: "Foreign note" };
}
