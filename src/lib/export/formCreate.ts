import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDropdown,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  rgb,
  type PDFField,
  type PDFForm,
  type PDFPage,
} from "@cantoo/pdf-lib";
import type { FormWidget } from "../model/types";
import { hexToRgb, type Rgb } from "./color";
import { pdfNumber } from "./content";
import type { ExportContext } from "./exportContext";
import type { EmbeddedFont } from "./fontRegistry";
import { keepingDefaultAppearance } from "./fieldAppearance";
import { asDict } from "./pdfObjects";
import { signatureAppearance } from "./appearance/signature";

/** Resource name of the field font in the AcroForm `/DR` dictionary. */
export const FIELD_FONT_RESOURCE = "NdvSans";

/**
 * Creates PDF form fields for model widgets that do not come from the source file.
 *
 * Widgets sharing a name become widgets of one field (radio groups, repeated fields). When the
 * file already has a field of that name and type, the new widgets join it.
 *
 * @param ctx - Export context.
 * @param form - pdf-lib form of the output document.
 * @param font - Embedded font for text appearances.
 * @returns The widget dictionary written for each model widget id.
 */
export function createFields(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
): Map<string, PDFDict> {
  const created = new Map<string, PDFDict>();
  registerFieldFont(ctx, form, font);
  const groups = new Map<string, FormWidget[]>();
  for (const widget of ctx.model.fields) {
    if (widget.sourceId !== undefined || !ctx.pageById.has(widget.pageId)) continue;
    const group = groups.get(widget.name) ?? [];
    group.push(widget);
    groups.set(widget.name, group);
  }
  for (const [name, widgets] of groups) {
    try {
      createField(ctx, form, font, name, widgets, created);
    } catch (error) {
      ctx.warn({
        code: "FIELD_CREATE",
        message: `Field "${name}" could not be created: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  return created;
}

function createField(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  name: string,
  widgets: FormWidget[],
  created: Map<string, PDFDict>,
): void {
  const first = widgets[0];
  const existing = form.getFieldMaybe(name);
  const matching = widgets.filter((w) => w.type === first.type);
  if (matching.length < widgets.length) {
    ctx.warn({
      code: "FIELD_TYPE_CONFLICT",
      message: `Widgets of field "${name}" have different types; only ${first.type} widgets were written.`,
    });
  }
  if (existing && !matchesType(existing, first.type)) {
    ctx.warn({
      code: "FIELD_TYPE_CONFLICT",
      message: `The document already has a field "${name}" of another type; the new widgets were skipped.`,
    });
    return;
  }
  const field = createWidgets(ctx, form, font, existing, first, matching);
  if (!field) return;
  copyTooltipToWidgets(field);
  // New widgets are the last ones of the field, in model order.
  const all = field.acroField.getWidgets();
  matching.forEach((w, i) => created.set(w.id, all[all.length - matching.length + i].dict));
}

function createWidgets(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  existing: PDFField | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFField | undefined {
  switch (first.type) {
    case "text":
      return createText(ctx, form, font, existing as PDFTextField | undefined, first, widgets);
    case "checkbox":
      return createCheckBox(ctx, form, existing as PDFCheckBox | undefined, first, widgets);
    case "radio":
      return createRadio(ctx, form, existing as PDFRadioGroup | undefined, first, widgets);
    case "listbox":
      return createListBox(ctx, form, font, existing as PDFOptionList | undefined, first, widgets);
    case "combobox":
      return createComboBox(ctx, form, font, existing as PDFDropdown | undefined, first, widgets);
    case "signature":
      return createSignature(ctx, form, existing, first, widgets);
    case "label":
      return createLabel(ctx, form, font, existing as PDFTextField | undefined, first, widgets);
  }
}

function matchesType(field: PDFField, type: FormWidget["type"]): boolean {
  switch (type) {
    case "text":
      return field instanceof PDFTextField;
    case "checkbox":
      return field instanceof PDFCheckBox;
    case "radio":
      return field instanceof PDFRadioGroup;
    case "listbox":
      return field instanceof PDFOptionList;
    case "combobox":
      return field instanceof PDFDropdown;
    case "signature":
      return field.acroField.dict.get(PDFName.of("FT")) === PDFName.of("Sig");
    case "label":
      return field instanceof PDFTextField;
  }
}

/** FD3: a label is a read-only text field holding its text, without border or background. */
function createLabel(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  existing: PDFTextField | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFTextField {
  const field = existing ?? form.createTextField(first.name);
  if (!existing) {
    field.acroField.setDefaultAppearance(defaultAppearance(first));
    field.enableReadOnly();
    ctx.fonts.checkFieldText(font, first.text ?? "");
    field.setText(first.text || undefined);
  }
  for (const widget of widgets) {
    keepingDefaultAppearance(field, () =>
      field.addToPage(pageOf(ctx, widget), placement(widget, font)),
    );
  }
  return field;
}

function createText(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  existing: PDFTextField | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFTextField {
  const field = existing ?? form.createTextField(first.name);
  if (!existing) {
    field.acroField.setDefaultAppearance(defaultAppearance(first));
    if (first.multiline) field.enableMultiline();
    if (first.maxLength !== null && first.maxLength > 0) field.setMaxLength(first.maxLength);
    applyCommonFlags(field, first);
  }
  for (const widget of widgets) {
    keepingDefaultAppearance(field, () =>
      field.addToPage(pageOf(ctx, widget), placement(widget, font)),
    );
  }
  return field;
}

function createCheckBox(
  ctx: ExportContext,
  form: PDFForm,
  existing: PDFCheckBox | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFCheckBox {
  const field = existing ?? form.createCheckBox(first.name);
  if (!existing) applyCommonFlags(field, first);
  for (const widget of widgets) {
    keepingDefaultAppearance(field, () => field.addToPage(pageOf(ctx, widget), placement(widget)));
    const widgetDicts = field.acroField.getWidgets();
    renameOnState(widgetDicts[widgetDicts.length - 1].dict, widget.exportValue);
  }
  return field;
}

/** pdf-lib always names the checked state `/Yes`; the model may use another export value. */
function renameOnState(widget: PDFDict, exportValue: string): void {
  const value = exportValue.trim();
  if (value === "" || value === "Yes" || value === "Off") return;
  const ap = asDict(widget.context, widget.get(PDFName.of("AP")));
  for (const key of ["N", "D"]) {
    const states = ap && asDict(widget.context, ap.get(PDFName.of(key)));
    const on = states?.get(PDFName.of("Yes"));
    if (!states || !on) continue;
    states.delete(PDFName.of("Yes"));
    states.set(PDFName.of(value), on);
  }
}

function createRadio(
  ctx: ExportContext,
  form: PDFForm,
  existing: PDFRadioGroup | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFRadioGroup {
  const field = existing ?? form.createRadioGroup(first.name);
  if (!existing) applyCommonFlags(field, first);
  for (const widget of widgets) {
    const value = widget.exportValue.trim() === "" ? "Choice" : widget.exportValue;
    keepingDefaultAppearance(field, () =>
      field.addOptionToPage(value, pageOf(ctx, widget), placement(widget)),
    );
  }
  return field;
}

function createListBox(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  existing: PDFOptionList | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFOptionList {
  const field = existing ?? form.createOptionList(first.name);
  if (!existing) {
    field.acroField.setDefaultAppearance(defaultAppearance(first));
    field.setOptions(first.options);
    if (first.multiSelect) field.enableMultiselect();
    applyCommonFlags(field, first);
  }
  for (const widget of widgets) {
    keepingDefaultAppearance(field, () =>
      field.addToPage(pageOf(ctx, widget), placement(widget, font)),
    );
  }
  return field;
}

function createComboBox(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  existing: PDFDropdown | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFDropdown {
  const field = existing ?? form.createDropdown(first.name);
  if (!existing) {
    field.acroField.setDefaultAppearance(defaultAppearance(first));
    field.setOptions(first.options);
    if (first.editable) field.enableEditing();
    applyCommonFlags(field, first);
  }
  for (const widget of widgets) {
    keepingDefaultAppearance(field, () =>
      field.addToPage(pageOf(ctx, widget), placement(widget, font)),
    );
  }
  return field;
}

/**
 * pdf-lib cannot create signature fields. A text field is created instead (that handles dotted
 * names and the field hierarchy) and turned into an unsigned `/FT /Sig` field with its own
 * widget.
 */
function createSignature(
  ctx: ExportContext,
  form: PDFForm,
  existing: PDFField | undefined,
  first: FormWidget,
  widgets: FormWidget[],
): PDFField | undefined {
  const { context } = ctx.doc;
  const field = existing ?? form.createTextField(first.name);
  const dict = field.acroField.dict;
  if (!existing) {
    dict.set(PDFName.of("FT"), PDFName.of("Sig"));
    dict.delete(PDFName.of("DA"));
    applyCommonFlags(field, first);
  }
  const kids = dict.lookupMaybe(PDFName.of("Kids"), PDFArray);
  if (!kids) {
    // The existing field is a combined field/widget dictionary; it cannot take more widgets.
    ctx.warn({
      code: "FIELD_TYPE_CONFLICT",
      message: `Signature field "${first.name}" cannot take additional widgets.`,
    });
    return undefined;
  }
  for (const widget of widgets) {
    const page = pageOf(ctx, widget);
    const widgetDict = context.obj({
      Type: "Annot",
      Subtype: "Widget",
      Rect: [...widget.rect],
      F: 4,
      P: page.ref,
      Parent: field.ref,
      MK: {
        ...(widget.borderColor ? { BC: [...hexToRgb(widget.borderColor)] } : {}),
        ...(widget.backgroundColor ? { BG: [...hexToRgb(widget.backgroundColor)] } : {}),
      },
    });
    widgetDict.set(PDFName.of("AP"), context.obj({ N: signatureAppearance(ctx.doc, widget) }));
    const ref = context.register(widgetDict);
    kids.push(ref);
    page.node.addAnnot(ref);
  }
  return field;
}

function applyCommonFlags(field: PDFField, widget: FormWidget): void {
  if (widget.required) field.enableRequired();
  if (widget.readOnly) field.enableReadOnly();
  if (widget.tooltip.trim() !== "") {
    field.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText(widget.tooltip));
  }
}

/**
 * Copies the tooltip onto the field's widgets too. `/TU` belongs to the field, but pdf.js (and
 * with it this viewer) reads it from the widget dictionary only.
 */
function copyTooltipToWidgets(field: PDFField): void {
  const tooltip = field.acroField.dict.get(PDFName.of("TU"));
  if (!tooltip) return;
  for (const widget of field.acroField.getWidgets()) widget.dict.set(PDFName.of("TU"), tooltip);
}

function pageOf(ctx: ExportContext, widget: FormWidget): PDFPage {
  return (ctx.pageById.get(widget.pageId) as NonNullable<ReturnType<typeof ctx.pageById.get>>).page;
}

function toColor(value: Rgb) {
  return rgb(value[0], value[1], value[2]);
}

function placement(widget: FormWidget, font?: EmbeddedFont) {
  const [x1, y1, x2, y2] = widget.rect;
  return {
    x: x1,
    y: y1,
    width: x2 - x1,
    height: y2 - y1,
    // Keys are always present: pdf-lib substitutes defaults (white, black) for missing keys.
    textColor: undefined,
    backgroundColor: widget.backgroundColor ? toColor(hexToRgb(widget.backgroundColor)) : undefined,
    borderColor: widget.borderColor ? toColor(hexToRgb(widget.borderColor)) : undefined,
    borderWidth: widget.borderColor ? 1 : 0,
    ...(font ? { font: font.font } : {}),
  };
}

/**
 * Builds the `/DA` string of a new text or choice field.
 *
 * @param widget - Model widget with font size and text colour.
 * @returns e.g. `/NdvSans 12 Tf 0 0 0 rg`; size 0 means auto-size.
 */
export function defaultAppearance(widget: Pick<FormWidget, "fontSize" | "textColor">): string {
  const color = hexToRgb(widget.textColor).map(pdfNumber).join(" ");
  return `/${FIELD_FONT_RESOURCE} ${pdfNumber(Math.max(widget.fontSize, 0))} Tf ${color} rg`;
}

/**
 * Puts the field font into `/DR` so viewers that rebuild appearances use the embedded font.
 *
 * @param ctx - Export context.
 * @param form - pdf-lib form of the output document.
 * @param font - The embedded field font.
 */
export function registerFieldFont(ctx: ExportContext, form: PDFForm, font: EmbeddedFont): void {
  const { context } = ctx.doc;
  const acroForm = form.acroForm.dict;
  let dr = asDict(context, acroForm.get(PDFName.of("DR")));
  if (!dr) {
    dr = context.obj({});
    acroForm.set(PDFName.of("DR"), dr);
  }
  let fonts = asDict(context, dr.get(PDFName.of("Font")));
  if (!fonts) {
    fonts = context.obj({});
    dr.set(PDFName.of("Font"), fonts);
  }
  fonts.set(PDFName.of(FIELD_FONT_RESOURCE), font.font.ref);
}
