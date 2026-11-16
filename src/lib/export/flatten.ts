import {
  concatTransformationMatrix,
  drawObject,
  PDFDict,
  PDFName,
  PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
  type PDFContext,
  type PDFPage,
} from "@cantoo/pdf-lib";
import type { OutputPage } from "./assemble";
import { normalizeRect } from "./appearance/geometry";
import {
  AnnotFlag,
  annotFlags,
  asArray,
  asDict,
  nameOf,
  numbersOf,
  refsOf,
  removeRef,
} from "./pdfObjects";
import type { WarningSink } from "./types";

/**
 * Which annotations a flatten pass draws into the page and removes: true draws and removes,
 * `"remove"` removes without drawing (e.g. the comment thread of a flattened annotation).
 */
export type FlattenFilter = (
  subtype: string | undefined,
  annot: PDFDict,
  ref: PDFRef,
) => boolean | "remove";

/** Annotation subtypes never written to the page content: popups have no visual of their own. */
const NEVER_DRAWN = new Set(["Popup"]);

/**
 * Draws the normal appearance of matching annotations into the page content, in their stacking
 * order, and removes them (with their popups) from the page.
 *
 * Hidden and NoView annotations are removed without drawing, as viewers do not show them.
 *
 * @param output - Output page.
 * @param outputIndex - Page index for warnings.
 * @param filter - Selects the annotations to flatten by subtype.
 * @param warn - Receives a warning for annotations without an appearance stream.
 */
export function flattenPage(
  output: OutputPage,
  outputIndex: number,
  filter: FlattenFilter,
  warn: WarningSink,
): void {
  const { page } = output;
  const { context } = page.doc;
  const annots = asArray(context, page.node.get(PDFName.of("Annots")));
  if (!annots) return;
  const removed = new Set<PDFRef>();
  let missingAppearance = 0;
  for (const ref of refsOf(annots)) {
    const annot = asDict(context, ref);
    const subtype = annot && nameOf(context, annot, "Subtype");
    const verdict = annot && filter(subtype, annot, ref);
    if (!annot || !verdict) continue;
    removed.add(ref);
    const popup = annot.get(PDFName.of("Popup"));
    if (popup instanceof PDFRef) removed.add(popup);
    if (verdict === "remove" || NEVER_DRAWN.has(subtype as string)) continue;
    if (annotFlags(context, annot) & (AnnotFlag.Hidden | AnnotFlag.NoView)) continue;
    if (!drawAppearance(page, annot)) missingAppearance++;
  }
  for (const ref of removed) removeRef(annots, ref);
  if (missingAppearance > 0) {
    warn({
      code: "FLATTEN_NO_APPEARANCE",
      message: `${missingAppearance} annotation(s) without appearance stream were removed instead of flattened.`,
      pageIndex: outputIndex,
    });
  }
}

/**
 * Selects the appearance stream to flatten: `/AP /N`, or for state-dependent appearances
 * (check boxes, radio buttons) the entry named by `/AS`.
 *
 * @param context - Document context.
 * @param annot - Annotation dictionary.
 * @returns The stream reference, registering direct streams, or `undefined`.
 */
export function normalAppearance(context: PDFContext, annot: PDFDict): PDFRef | undefined {
  const ap = asDict(context, annot.get(PDFName.of("AP")));
  let normal = ap?.get(PDFName.of("N"));
  const resolved = normal instanceof PDFRef ? context.lookup(normal) : normal;
  if (resolved instanceof PDFDict && !(resolved instanceof PDFStream)) {
    const state = annot.get(PDFName.of("AS"));
    normal = state instanceof PDFName ? resolved.get(state) : undefined;
  }
  if (normal instanceof PDFRef)
    return context.lookup(normal) instanceof PDFStream ? normal : undefined;
  return normal instanceof PDFStream ? context.register(normal) : undefined;
}

function drawAppearance(page: PDFPage, annot: PDFDict): boolean {
  const { context } = page.doc;
  const ref = normalAppearance(context, annot);
  const rect = numbersOf(context, annot, "Rect");
  if (!ref || !rect || rect.length !== 4) return false;
  const stream = context.lookup(ref) as PDFStream;
  const bbox = numbersOf(context, stream.dict, "BBox");
  if (!bbox || bbox.length !== 4) return false;
  const matrix = numbersOf(context, stream.dict, "Matrix") ?? [1, 0, 0, 1, 0, 0];
  const placement = placementMatrix(normalizeRect(rect), bbox, matrix);
  if (!placement) return true;
  const name = page.node.newXObject("FlatAnnot", ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...placement),
    drawObject(name),
    popGraphicsState(),
  );
  return true;
}

type Matrix = [number, number, number, number, number, number];

/**
 * Computes the matrix that maps an appearance into its annotation rectangle (ISO 32000-1,
 * 12.5.5): the form matrix transforms the bounding box, and the result is scaled and moved onto
 * `/Rect`. The form matrix itself is applied by the `Do` operator.
 *
 * @param rect - Normalized annotation rectangle.
 * @param bbox - Form bounding box.
 * @param matrix - Form matrix.
 * @returns The placement matrix, or `undefined` for an empty box (nothing visible).
 */
export function placementMatrix(
  rect: readonly number[],
  bbox: readonly number[],
  matrix: readonly number[],
): Matrix | undefined {
  const [a, b, c, d, e, f] = matrix;
  const corners = [
    [bbox[0], bbox[1]],
    [bbox[2], bbox[1]],
    [bbox[0], bbox[3]],
    [bbox[2], bbox[3]],
  ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(...xs) - minX;
  const height = Math.max(...ys) - minY;
  if (width === 0 || height === 0) return undefined;
  const scaleX = (rect[2] - rect[0]) / width;
  const scaleY = (rect[3] - rect[1]) / height;
  return [scaleX, 0, 0, scaleY, rect[0] - minX * scaleX, rect[1] - minY * scaleY];
}

/**
 * Removes annotations from every output page.
 *
 * @param outputPages - Output pages.
 * @param filter - Selects the annotations to remove by subtype.
 */
export function removeAnnotations(
  outputPages: readonly OutputPage[],
  filter: (subtype: string | undefined) => boolean,
): void {
  for (const { page } of outputPages) {
    const { context } = page.doc;
    const annots = asArray(context, page.node.get(PDFName.of("Annots")));
    if (!annots) continue;
    for (const ref of refsOf(annots)) {
      const annot = asDict(context, ref);
      if (annot && filter(nameOf(context, annot, "Subtype"))) removeRef(annots, ref);
    }
  }
}

/**
 * Filter for markup annotations: everything except links and form widgets.
 *
 * @param subtype - Annotation subtype.
 * @returns True for markup annotations and popups.
 */
export function isMarkup(subtype: string | undefined): boolean {
  return subtype !== "Link" && subtype !== "Widget";
}
