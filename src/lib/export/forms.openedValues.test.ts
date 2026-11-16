// @vitest-environment node
/**
 * spec-hardening D-4: the export writes a form value, and regenerates its appearance, only for
 * fields whose model value differs from the value snapshot taken at open
 * (`SourceFile.openedFormValues`), so unchanged fields keep their original `/AP`: here a
 * number-formatted text field, a comb text field and a check box with the export value `Ja`.
 */
import { PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { buildFormFidelityPdf, FORM_FIDELITY } from "../../../tests/fixtures/dataSafetyPdfs";
import { pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { streamText } from "../../../tests/fixtures/export/inspect";
import {
  makeExportOptions,
  makeModel,
  makeSource,
  makeWidget,
} from "../../../tests/fixtures/factories";
import type { FieldValue, SourceFile } from "../model/types";
import { buildPdf } from "./buildPdf";

const { amount, code, agree, note } = FORM_FIDELITY;

/** The values the importer reads from the fixture at open. */
const OPENED: Record<string, FieldValue> = {
  [amount.name]: amount.value,
  [code.name]: code.value,
  [agree.name]: true,
  [note.name]: note.value,
};

/** Exports the fixture with all its widgets imported, the given model values and snapshot. */
async function exportForm(
  formValues: Record<string, FieldValue>,
  openedFormValues: Record<string, FieldValue> | undefined = OPENED,
): Promise<PDFDocument> {
  const { bytes, widgetIds } = await buildFormFidelityPdf();
  // The fixture's own rects: a widget at another rect counts as resized and gets a new appearance.
  const form = (await PDFDocument.load(bytes)).getForm();
  const rectOf = (name: string): [number, number, number, number] => {
    const { x, y, width, height } = form.getField(name).acroField.getWidgets()[0].getRectangle();
    return [x, y, x + width, y + height];
  };
  const widget = (name: string, type: "text" | "checkbox", exportValue = "Yes") =>
    makeWidget({
      pageId: "page-1",
      name,
      type,
      exportValue,
      sourceId: widgetIds[name],
      rect: rectOf(name),
    });
  // Declared loosely so the test runs before the field exists on the type.
  const source = makeSource(bytes, {
    importedIds: Object.values(widgetIds),
    ...({ openedFormValues } as Partial<SourceFile>),
  });
  const { bytes: out } = await buildPdf(
    makeModel({
      pages: [pdfPage("page-1", "main", 0)],
      fields: [
        widget(amount.name, "text"),
        widget(code.name, "text"),
        widget(agree.name, "checkbox", agree.onValue),
        widget(note.name, "text"),
      ],
      formValues,
    }),
    new Map([["main", source]]),
    makeExportOptions(),
    nodeFontProvider(),
  );
  return PDFDocument.load(out, { updateMetadata: false });
}

/** Text of the normal appearance of a field's first widget (for check boxes: of `state`). */
function normalAppearance(doc: PDFDocument, fieldName: string, state?: string): string {
  const widget = doc.getForm().getField(fieldName).acroField.getWidgets()[0];
  const ap = widget.dict.lookup(PDFName.of("AP"), PDFDict);
  const normal =
    state === undefined
      ? ap.get(PDFName.of("N"))
      : ap.lookup(PDFName.of("N"), PDFDict).get(PDFName.of(state));
  if (!(normal instanceof PDFRef)) throw new Error(`No /AP /N reference for ${fieldName}`);
  return streamText(doc, normal);
}

describe("buildPdf with the form values snapshot taken at open (D-4)", () => {
  describe("another field changed", () => {
    const changedNote = () => exportForm({ ...OPENED, [note.name]: "after" });

    it("keeps the original appearance and value of the number-formatted text field", async () => {
      const out = await changedNote();

      expect(normalAppearance(out, amount.name)).toContain(amount.marker);
      expect(out.getForm().getTextField(amount.name).getText()).toBe(amount.value);
    });

    it("keeps the original appearance and value of the comb text field", async () => {
      const out = await changedNote();

      expect(normalAppearance(out, code.name)).toContain(code.marker);
      expect(out.getForm().getTextField(code.name).getText()).toBe(code.value);
    });

    it("keeps the check box value, state and appearance for its export value", async () => {
      const out = await changedNote();
      const field = out.getForm().getCheckBox(agree.name);
      const widget = field.acroField.getWidgets()[0];

      expect(field.acroField.dict.get(PDFName.of("V"))).toBe(PDFName.of(agree.onValue));
      expect(widget.dict.get(PDFName.of("AS"))).toBe(PDFName.of(agree.onValue));
      expect(normalAppearance(out, agree.name, agree.onValue)).toContain(agree.marker);
    });

    it("writes the changed value and regenerates that field's appearance", async () => {
      const out = await changedNote();

      expect(out.getForm().getTextField(note.name).getText()).toBe("after");
      expect(normalAppearance(out, note.name)).not.toContain(note.marker);
    });
  });

  it("keeps every original appearance when no value differs from the snapshot", async () => {
    const out = await exportForm(OPENED);

    for (const field of [amount, code, note]) {
      expect(normalAppearance(out, field.name), field.name).toContain(field.marker);
    }
  });

  it("writes an unchecked check box and drops its original on appearance state", async () => {
    const out = await exportForm({ ...OPENED, [agree.name]: false });
    const field = out.getForm().getCheckBox(agree.name);

    expect(field.isChecked()).toBe(false);
    expect(field.acroField.getWidgets()[0].dict.get(PDFName.of("AS"))).toBe(PDFName.of("Off"));
  });
});
