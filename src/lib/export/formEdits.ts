import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFString,
  PDFTextField,
  type PDFField,
  type PDFForm,
} from "@cantoo/pdf-lib";
import type { FormWidget } from "../model/types";
import { hexToRgb } from "./color";
import { pdfNumber } from "./content";
import type { ExportContext } from "./exportContext";
import type { EmbeddedFont } from "./fontRegistry";
import { FIELD_FONT_RESOURCE, registerFieldFont } from "./formCreate";
import { asDict } from "./pdfObjects";
import type { PlacedWidget } from "./widgets";

/**
 * Private key on a label's widget (FD3/FD4): `true` for a label, or a reference to the widget of
 * the check box or radio button it is the caption of. Other tools ignore it and show a read-only
 * text field.
 */
export const LABEL_KEY = "NdvLabel";

const EDITABLE = [
  "fontSize",
  "textColor",
  "tooltip",
  "readOnly",
  "required",
  "borderColor",
  "backgroundColor",
  "exportValue",
  "text",
] as const satisfies ReadonlyArray<keyof FormWidget>;

/** Properties whose change needs a new appearance stream. */
const VISUAL = new Set<string>(["fontSize", "textColor", "borderColor", "backgroundColor", "text"]);

/**
 * Writes the properties of imported widgets that differ from the file as opened (FD0), and only
 * those (C7): `/DA` on every holder that has one (else the widget), `/TU` on field and widgets,
 * the ReadOnly and Required bits, `/MK` colours, a check box or radio export value, and a label's
 * text. Field-level values come from the field's first model widget. Changed fields get a new
 * appearance.
 *
 * @param ctx - Export context.
 * @param form - pdf-lib form of the output document.
 * @param font - Embedded field font, for a `/DA` that names no font.
 * @param placed - Imported widgets by model id, from `placeImportedWidgets`.
 */
export function writeImportedChanges(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  placed: ReadonlyMap<string, PlacedWidget>,
): void {
  const fieldOf = new Map<PDFDict, PDFField>();
  for (const field of form.getFields()) {
    for (const widget of field.acroField.getWidgets()) fieldOf.set(widget.dict, field);
  }
  for (const w of ctx.model.fields) {
    const entry = placed.get(w.id);
    const opened = entry?.opened;
    const field = entry && fieldOf.get(entry.dict);
    if (!entry || !opened || !field) continue;
    const changed = EDITABLE.filter((key) => w[key] !== opened[key]);
    if (changed.length === 0) continue;
    if (changed.includes("fontSize") || changed.includes("textColor")) {
      writeDefaultAppearance(ctx, form, font, field, entry.dict, w, changed.includes("fontSize"));
    }
    if (changed.includes("borderColor") || changed.includes("backgroundColor")) {
      writeColors(entry.dict, w);
    }
    if (changed.includes("exportValue")) renameExportValue(field, entry.dict, opened, w);
    writeFieldLevel(field, ctx.model.fields.find((f) => f.name === w.name) ?? w, changed);
    if (changed.some((key) => VISUAL.has(key))) form.markFieldAsDirty(field.ref);
  }
}

function writeDefaultAppearance(
  ctx: ExportContext,
  form: PDFForm,
  font: EmbeddedFont,
  field: PDFField,
  widget: PDFDict,
  w: FormWidget,
  sizeChanged: boolean,
): void {
  const holders = [field.acroField.dict, widget].filter((h) => h.has(PDFName.of("DA")));
  const old =
    daText(widget.lookup(PDFName.of("DA"))) ??
    field.acroField.getDefaultAppearance() ??
    daText(form.acroForm.dict.lookup(PDFName.of("DA")));
  const tf = /\/([^\s/]+)\s+([\d.]+)\s+Tf/.exec(old ?? "");
  let name = tf?.[1];
  if (!name) {
    name = FIELD_FONT_RESOURCE;
    registerFieldFont(ctx, form, font);
  }
  const color = hexToRgb(w.textColor).map(pdfNumber).join(" ");
  // C7: a colour-only change keeps the file's size, including 0 (auto), which imports as 12.
  const size = !sizeChanged && tf ? tf[2] : pdfNumber(Math.max(w.fontSize, 0));
  const da = PDFString.of(`/${name} ${size} Tf ${color} rg`);
  for (const holder of holders.length > 0 ? holders : [widget]) holder.set(PDFName.of("DA"), da);
}

function daText(value: unknown): string | undefined {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

function writeColors(widget: PDFDict, w: FormWidget): void {
  let mk = asDict(widget.context, widget.get(PDFName.of("MK")));
  if (!mk) {
    mk = widget.context.obj({});
    widget.set(PDFName.of("MK"), mk);
  }
  for (const [key, color] of [
    ["BC", w.borderColor],
    ["BG", w.backgroundColor],
  ] as const) {
    if (color) mk.set(PDFName.of(key), widget.context.obj([...hexToRgb(color)]));
    else mk.delete(PDFName.of(key));
  }
}

/**
 * Writes the field-level properties in `changed` only (C7): the model's tooltip is the widget's
 * `/TU`, so rewriting an unchanged one would drop a `/TU` that only the parent field has.
 */
function writeFieldLevel(field: PDFField, first: FormWidget, changed: readonly string[]): void {
  if (changed.includes("readOnly")) {
    if (first.readOnly || first.type === "label") field.enableReadOnly();
    else field.disableReadOnly();
  }
  if (changed.includes("required")) {
    if (first.required) field.enableRequired();
    else field.disableRequired();
  }
  if (changed.includes("tooltip")) {
    const holders = [field.acroField.dict, ...field.acroField.getWidgets().map((w) => w.dict)];
    // pdf.js reads `/TU` from the widget, so it goes on the widgets too (as for new fields).
    for (const holder of holders) {
      if (first.tooltip.trim() === "") holder.delete(PDFName.of("TU"));
      else holder.set(PDFName.of("TU"), PDFHexString.fromText(first.tooltip));
    }
  }
  if (changed.includes("text") && first.type === "label" && field instanceof PDFTextField) {
    field.setText(first.text || undefined);
  }
}

/**
 * Renames a check box or radio export value. With `/Opt` the states are indexes, so only the
 * `/Opt` entry of the widget changes (C3); otherwise the on-state key of `/AP /N` and `/D`, `/AS`
 * and the field's `/V` and `/DV` are renamed (C1, C7).
 */
function renameExportValue(
  field: PDFField,
  widget: PDFDict,
  opened: FormWidget,
  w: FormWidget,
): void {
  const opt = field.acroField.dict.lookupMaybe(PDFName.of("Opt"), PDFArray);
  if (opt) {
    const index = field.acroField.getWidgets().findIndex((x) => x.dict === widget);
    if (index >= 0 && index < opt.size()) opt.set(index, PDFHexString.fromText(w.exportValue));
    return;
  }
  const from = PDFName.of(opened.exportValue);
  const to = PDFName.of(w.exportValue);
  const ap = asDict(widget.context, widget.get(PDFName.of("AP")));
  for (const key of ["N", "D"]) {
    const states = ap && asDict(widget.context, ap.get(PDFName.of(key)));
    const on = states?.get(from);
    if (!states || !on) continue;
    states.delete(from);
    states.set(to, on);
  }
  if (widget.get(PDFName.of("AS")) === from) widget.set(PDFName.of("AS"), to);
  for (const key of ["V", "DV"]) {
    const holder = field.acroField.dict;
    if (holder.get(PDFName.of(key)) === from) holder.set(PDFName.of(key), to);
  }
}

/**
 * Marks label widgets with {@link LABEL_KEY}: a reference to the box widget for a caption, else
 * `true`, so this viewer recognises labels and captions when the file is reopened.
 *
 * @param ctx - Export context.
 * @param widgets - Output widget dictionaries by model id (created and imported).
 */
export function linkLabels(ctx: ExportContext, widgets: ReadonlyMap<string, PDFDict>): void {
  for (const w of ctx.model.fields) {
    const dict = w.type === "label" ? widgets.get(w.id) : undefined;
    if (!dict) continue;
    const box = w.captionOf === undefined ? undefined : widgets.get(w.captionOf);
    const ref = box && ctx.doc.context.getObjectRef(box);
    dict.set(PDFName.of(LABEL_KEY), ref ?? PDFBool.True);
  }
}
