import { PDFName, PDFRef, type PDFContext, type PDFDict, type PDFDocument } from "@cantoo/pdf-lib";
import type { OutputPage } from "./assemble";
import { acroFormOf } from "./formTree";
import { asArray, asDict, nameOf, refsOf } from "./pdfObjects";

/** Action types PDF/A-1 or PDF/A-2/3 forbid (ISO 19005-1 6.6.1, ISO 19005-2 6.5.1). */
const FORBIDDEN_ACTIONS = new Set([
  "Launch",
  "Sound",
  "Movie",
  "ResetForm",
  "ImportData",
  "JavaScript",
  "Hide",
  "SetOCGState",
  "Rendition",
  "Trans",
  "GoTo3DView",
  "SetState",
  "NOP",
]);

/** The only named actions PDF/A permits. */
const ALLOWED_NAMED = new Set(["NextPage", "PrevPage", "FirstPage", "LastPage"]);

const MAX_CHAIN = 64;

/**
 * Tells whether an action, including its `/Next` chain, is allowed in PDF/A.
 *
 * @param context - Document context.
 * @param action - Action dictionary.
 * @param depth - Recursion depth guard.
 * @returns False when any action in the chain is forbidden.
 */
export function isAllowedAction(context: PDFContext, action: PDFDict, depth = 0): boolean {
  if (depth > MAX_CHAIN) return false;
  const type = nameOf(context, action, "S");
  if (type === undefined || FORBIDDEN_ACTIONS.has(type)) return false;
  if (type === "Named" && !ALLOWED_NAMED.has(nameOf(context, action, "N") ?? "")) return false;
  const next = action.get(PDFName.of("Next"));
  const nextList = asArray(context, next);
  const chain = nextList
    ? Array.from({ length: nextList.size() }, (_, i) => asDict(context, nextList.get(i)))
    : [asDict(context, next)];
  return chain.every((item) => item === undefined || isAllowedAction(context, item, depth + 1));
}

/**
 * Removes JavaScript and the other actions PDF/A forbids: document and page additional
 * actions, forbidden `/OpenAction`, link and widget actions, outline actions and the document
 * JavaScript name tree.
 *
 * @param doc - Output document.
 * @param outputPages - Output pages.
 * @returns Number of removed actions, for a warning.
 */
export function removeForbiddenActions(
  doc: PDFDocument,
  outputPages: readonly OutputPage[],
): number {
  const { context } = doc;
  let removed = 0;
  const strip = (dict: PDFDict, key: "A" | "OpenAction") => {
    const action = asDict(context, dict.get(PDFName.of(key)));
    if (action && !isAllowedAction(context, action)) {
      dict.delete(PDFName.of(key));
      removed++;
    }
  };
  const dropAdditional = (dict: PDFDict) => {
    if (dict.has(PDFName.of("AA"))) {
      dict.delete(PDFName.of("AA"));
      removed++;
    }
  };

  dropAdditional(doc.catalog);
  strip(doc.catalog, "OpenAction");
  const names = asDict(context, doc.catalog.get(PDFName.of("Names")));
  if (names?.has(PDFName.of("JavaScript"))) {
    names.delete(PDFName.of("JavaScript"));
    removed++;
  }
  for (const { page } of outputPages) {
    dropAdditional(page.node);
    for (const ref of refsOf(asArray(context, page.node.get(PDFName.of("Annots"))))) {
      const annot = asDict(context, ref);
      if (!annot) continue;
      dropAdditional(annot);
      strip(annot, "A");
    }
  }
  const acroForm = acroFormOf(doc, false);
  for (const ref of refsOf(acroForm && asArray(context, acroForm.get(PDFName.of("Fields"))))) {
    removed += dropFieldActions(context, ref, 0);
  }
  const outlines = asDict(context, doc.catalog.get(PDFName.of("Outlines")));
  if (outlines) stripOutlineActions(context, outlines, strip, 0);
  return removed;
}

function dropFieldActions(context: PDFContext, ref: PDFRef, depth: number): number {
  const field = asDict(context, ref);
  if (!field || depth > MAX_CHAIN) return 0;
  let removed = 0;
  if (field.has(PDFName.of("AA"))) {
    field.delete(PDFName.of("AA"));
    removed++;
  }
  for (const kid of refsOf(asArray(context, field.get(PDFName.of("Kids"))))) {
    removed += dropFieldActions(context, kid, depth + 1);
  }
  return removed;
}

function stripOutlineActions(
  context: PDFContext,
  node: PDFDict,
  strip: (dict: PDFDict, key: "A") => void,
  depth: number,
): void {
  if (depth > MAX_CHAIN) return;
  let ref = node.get(PDFName.of("First"));
  let visited = 0;
  while (ref instanceof PDFRef && visited++ < 100_000) {
    const item = asDict(context, ref);
    if (!item) break;
    strip(item, "A");
    stripOutlineActions(context, item, strip, depth + 1);
    ref = item.get(PDFName.of("Next"));
  }
}
