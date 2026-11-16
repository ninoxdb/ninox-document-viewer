import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFRef,
  type PDFContext,
  type PDFDocument,
  type PDFObjectCopier,
} from "@cantoo/pdf-lib";
import { asArray, asDict, nameOf, refsOf } from "./pdfObjects";

const MAX_DEPTH = 32;

/**
 * Returns the catalog's AcroForm dictionary.
 *
 * @param doc - Document.
 * @param create - Create an empty form with a `/Fields` array when missing.
 * @returns The AcroForm dictionary, or `undefined` when missing and `create` is false.
 */
export function acroFormOf(doc: PDFDocument, create: boolean): PDFDict | undefined {
  const existing = asDict(doc.context, doc.catalog.get(PDFName.of("AcroForm")));
  if (existing || !create) return existing;
  const form = doc.context.obj({ Fields: [] });
  doc.catalog.set(PDFName.of("AcroForm"), doc.context.register(form));
  return form;
}

/**
 * Returns the `/Fields` array of an AcroForm, creating it when missing.
 *
 * @param context - Document context.
 * @param acroForm - AcroForm dictionary.
 * @returns The fields array.
 */
export function fieldsOf(context: PDFContext, acroForm: PDFDict): PDFArray {
  const existing = asArray(context, acroForm.get(PDFName.of("Fields")));
  if (existing) return existing;
  const created = context.obj([]);
  acroForm.set(PDFName.of("Fields"), created);
  return created;
}

/**
 * Tells whether an annotation dictionary is a form widget.
 *
 * @param context - Document context.
 * @param dict - Annotation dictionary.
 * @returns True for `/Subtype /Widget`.
 */
export function isWidget(context: PDFContext, dict: PDFDict): boolean {
  return nameOf(context, dict, "Subtype") === "Widget";
}

/**
 * Walks up the `/Parent` chain of a widget or field.
 *
 * @param context - Document context.
 * @param ref - Widget or field reference.
 * @returns The top-level field, or `undefined` for a widget that belongs to no field.
 */
export function rootFieldOf(context: PDFContext, ref: PDFRef): PDFRef | undefined {
  let current = ref;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const dict = asDict(context, current);
    if (!dict) return undefined;
    const parent = dict.get(PDFName.of("Parent"));
    if (!(parent instanceof PDFRef)) {
      // A dictionary without parent is a root field only if it carries a field name.
      return dict.has(PDFName.of("T")) ? current : undefined;
    }
    current = parent;
  }
  return undefined;
}

/**
 * Adds the root fields of all given widgets to the AcroForm, so widgets copied from other files
 * become real, fillable fields.
 *
 * @param doc - Output document.
 * @param widgets - Widget references present on output pages.
 */
export function registerWidgetFields(doc: PDFDocument, widgets: readonly PDFRef[]): void {
  const roots = new Set<PDFRef>();
  for (const widget of widgets) {
    const root = rootFieldOf(doc.context, widget);
    if (root) roots.add(root);
  }
  if (roots.size === 0) return;
  const fields = fieldsOf(doc.context, acroFormOf(doc, true) as PDFDict);
  const known = new Set(refsOf(fields));
  for (const root of roots) {
    if (!known.has(root)) fields.push(root);
  }
}

/**
 * Removes widgets that are not on any output page from the field tree, then fields left without
 * widgets, then empty parent fields.
 *
 * @param doc - Output document.
 * @param present - Widgets present on output pages.
 */
export function pruneFields(doc: PDFDocument, present: ReadonlySet<PDFRef>): void {
  const acroForm = acroFormOf(doc, false);
  if (!acroForm) return;
  const fields = fieldsOf(doc.context, acroForm);
  pruneKids(doc.context, fields, present, 0);
}

function pruneKids(
  context: PDFContext,
  kids: PDFArray,
  present: ReadonlySet<PDFRef>,
  depth: number,
): void {
  for (let i = kids.size() - 1; i >= 0; i--) {
    const ref = kids.get(i);
    if (ref instanceof PDFRef && !keepNode(context, ref, present, depth)) kids.remove(i);
  }
}

function keepNode(
  context: PDFContext,
  ref: PDFRef,
  present: ReadonlySet<PDFRef>,
  depth: number,
): boolean {
  const dict = asDict(context, ref);
  if (!dict || depth > MAX_DEPTH) return false;
  const kids = asArray(context, dict.get(PDFName.of("Kids")));
  if (kids) {
    pruneKids(context, kids, present, depth + 1);
    return kids.size() > 0;
  }
  return isWidget(context, dict) && present.has(ref);
}

/**
 * Copies `/DR` font resources of a secondary source's AcroForm into the output AcroForm, so the
 * `/DA` strings of copied fields still name existing fonts.
 *
 * @param doc - Output document.
 * @param sourceDoc - Secondary source document.
 * @param copier - Copier from the source into the output document.
 */
export function mergeDefaultResources(
  doc: PDFDocument,
  sourceDoc: PDFDocument,
  copier: PDFObjectCopier,
): void {
  const sourceForm = acroFormOf(sourceDoc, false);
  const sourceDr = sourceForm && asDict(sourceDoc.context, sourceForm.get(PDFName.of("DR")));
  const sourceFonts = sourceDr && asDict(sourceDoc.context, sourceDr.get(PDFName.of("Font")));
  if (!sourceFonts) return;
  const form = acroFormOf(doc, true) as PDFDict;
  let dr = asDict(doc.context, form.get(PDFName.of("DR")));
  if (!dr) {
    dr = doc.context.obj({});
    form.set(PDFName.of("DR"), dr);
  }
  let fonts = asDict(doc.context, dr.get(PDFName.of("Font")));
  if (!fonts) {
    fonts = doc.context.obj({});
    dr.set(PDFName.of("Font"), fonts);
  }
  for (const [name, value] of sourceFonts.entries()) {
    if (!fonts.has(name)) fonts.set(name, copier.copy(value));
  }
}
