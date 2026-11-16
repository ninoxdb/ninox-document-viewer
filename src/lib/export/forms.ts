import { PDFName, PDFSignature, type PDFDict } from "@cantoo/pdf-lib";
import type { ExportContext } from "./exportContext";
import { keepingDefaultAppearance } from "./fieldAppearance";
import { createFields } from "./formCreate";
import { linkLabels, writeImportedChanges } from "./formEdits";
import { acroFormOf } from "./formTree";
import type { FieldValue } from "../model/types";
import { applyFormValues } from "./formValues";
import type { PlacedWidget } from "./widgets";

function changedValues(
  values: Readonly<Record<string, FieldValue>>,
  opened: Readonly<Record<string, FieldValue>> | undefined,
): Record<string, FieldValue> {
  if (!opened) return { ...values };
  return Object.fromEntries(
    Object.entries(values).filter(
      ([name, value]) =>
        !Object.hasOwn(opened, name) || JSON.stringify(opened[name]) !== JSON.stringify(value),
    ),
  );
}

/**
 * Brings the output form in line with the model: creates new fields, writes values and
 * regenerates appearances with the embedded field font.
 *
 * pdf-lib's own appearance pass is skipped on save because it would use the non-embedded
 * Helvetica. In PDF/A mode every field is regenerated, since existing appearances may use
 * non-embedded fonts, and `/NeedAppearances` is removed as PDF/A requires.
 *
 * @param ctx - Export context.
 * @param resizedWidgets - Imported widgets whose rectangle changed.
 * @param openedValues - Form values of the edited PDF as opened; only values that differ are
 *   written, so unchanged fields keep their original appearance (D-4). Absent: all are written.
 * @param placed - Imported widgets on the output pages; their changed properties are written (FD0).
 */
export async function updateForm(
  ctx: ExportContext,
  resizedWidgets: ReadonlySet<PDFDict>,
  openedValues?: Readonly<Record<string, FieldValue>>,
  placed: ReadonlyMap<string, PlacedWidget> = new Map(),
): Promise<void> {
  const hasNewWidgets = ctx.model.fields.some(
    (w) => w.sourceId === undefined && ctx.pageById.has(w.pageId),
  );
  const acroForm = acroFormOf(ctx.doc, false);
  if (!acroForm && !hasNewWidgets) return;
  if (acroForm?.has(PDFName.of("XFA"))) {
    // pdf-lib cannot update XFA; leaving it would make XFA viewers ignore the new values.
    acroForm.delete(PDFName.of("XFA"));
    ctx.warn({
      code: "XFA_REMOVED",
      message: "The XFA form data was removed; the AcroForm is kept.",
    });
  }

  const form = ctx.doc.getForm();
  const font = await ctx.fonts.get("Helvetica", false, false);
  const widgets = new Map([...placed].map(([id, { dict }]) => [id, dict]));
  if (hasNewWidgets) for (const [id, dict] of createFields(ctx, form, font)) widgets.set(id, dict);
  // Before the values: a renamed export value must exist when its option is selected.
  writeImportedChanges(ctx, form, font, placed);
  linkLabels(ctx, widgets);
  applyFormValues(
    form,
    changedValues(ctx.model.formValues, openedValues),
    ctx.fonts,
    font,
    ctx.warn,
  );

  for (const field of form.getFields()) {
    if (field instanceof PDFSignature) continue;
    const resized = field.acroField.getWidgets().some((w) => resizedWidgets.has(w.dict));
    if (resized || ctx.pdfaPart !== undefined) form.markFieldAsDirty(field.ref);
    if (!field.needsAppearancesUpdate()) continue;
    try {
      keepingDefaultAppearance(field, () => field.defaultUpdateAppearances(font.font));
    } catch (error) {
      ctx.warn({
        code: "FIELD_APPEARANCE",
        message: `Appearance of field "${field.getName()}" could not be generated: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  if (ctx.pdfaPart !== undefined) form.acroForm.dict.delete(PDFName.of("NeedAppearances"));
}
