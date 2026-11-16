import {
  PDFName,
  PDFNumber,
  type PDFAConformanceLevel,
  type PDFContext,
  type PDFDict,
  type PDFRef,
} from "@cantoo/pdf-lib";
import { conformExistingAttachments } from "./attachments";
import type { ExportContext } from "./exportContext";
import { removeForbiddenActions } from "./pdfaActions";
import { scanSourceContent } from "./pdfaScan";
import {
  AnnotFlag,
  annotFlags,
  asArray,
  asDict,
  nameOf,
  numberOf,
  numbersOf,
  refsOf,
  removeRef,
} from "./pdfObjects";

const CONFORMANCE: Record<1 | 2 | 3, PDFAConformanceLevel> = { 1: "1B", 2: "2B", 3: "3B" };

const PDFA1_ANNOTATIONS = [
  "Text",
  "Link",
  "FreeText",
  "Line",
  "Square",
  "Circle",
  "Highlight",
  "Underline",
  "Squiggly",
  "StrikeOut",
  "Stamp",
  "Ink",
  "Popup",
  "Widget",
  "PrinterMark",
  "TrapNet",
];

/**
 * Annotation types each part permits: PDF/A-1 the PDF 1.4 types except multimedia and file
 * attachments (ISO 19005-1 6.5.2), PDF/A-2/3 the ISO 32000-1 types except multimedia and 3D
 * (ISO 19005-2 6.3.1).
 */
const ALLOWED_ANNOTATIONS: Record<1 | 2 | 3, Set<string>> = {
  1: new Set(PDFA1_ANNOTATIONS),
  2: new Set([
    ...PDFA1_ANNOTATIONS,
    "Polygon",
    "PolyLine",
    "Caret",
    "FileAttachment",
    "Watermark",
    "Redact",
  ]),
  3: new Set([
    ...PDFA1_ANNOTATIONS,
    "Polygon",
    "PolyLine",
    "Caret",
    "FileAttachment",
    "Watermark",
    "Redact",
  ]),
};

const HIDING_FLAGS =
  AnnotFlag.Invisible | AnnotFlag.Hidden | AnnotFlag.NoView | AnnotFlag.ToggleNoView;

/**
 * Turns the output document into PDF/A-1b, 2b or 3b.
 *
 * pdf-lib's `convertToPDFA` adds the structural parts (output intent, XMP, file id, header).
 * This adds what it leaves out for the content the export controls: forbidden actions and
 * annotation types are removed, annotations are made printable and visible, PDF/A-1 loses
 * annotation transparency, and existing attachments are filtered. Problems in copied source
 * content that cannot be fixed cheaply are reported as warnings.
 *
 * @param ctx - Export context with `pdfaPart` set.
 */
export function applyPdfA(ctx: ExportContext): void {
  const part = ctx.pdfaPart;
  if (part === undefined) return;

  const removedActions = removeForbiddenActions(ctx.doc, ctx.outputPages);
  if (removedActions > 0) {
    ctx.warn({
      code: "PDFA_ACTIONS_REMOVED",
      message: `${removedActions} JavaScript or other actions not allowed in PDF/A were removed.`,
    });
  }
  conformAnnotations(ctx, part);
  conformExistingAttachments(ctx);
  if (part === 1 && ctx.doc.catalog.has(PDFName.of("OCProperties"))) {
    ctx.warn({
      code: "PDFA_SOURCE_OPTIONAL_CONTENT",
      message:
        "The document uses layers (optional content), which PDF/A-1 does not allow. Viewers show hidden layers.",
    });
  }
  ctx.doc.catalog.delete(PDFName.of("NeedsRendering"));
  for (const warning of scanSourceContent(ctx.outputPages, part)) ctx.warn(warning);
  ctx.doc.convertToPDFA({ conformance: CONFORMANCE[part] });
}

function conformAnnotations(ctx: ExportContext, part: 1 | 2 | 3): void {
  const { context } = ctx.doc;
  let removedTypes = 0;
  let madeOpaque = 0;
  let missingAppearance = 0;
  let convertedPolys = 0;
  ctx.outputPages.forEach(({ page }) => {
    const annots = asArray(context, page.node.get(PDFName.of("Annots")));
    const forbidden: PDFRef[] = [];
    for (const ref of refsOf(annots)) {
      const annot = asDict(context, ref);
      if (!annot) continue;
      let subtype = nameOf(context, annot, "Subtype") ?? "";
      if (part === 1 && (subtype === "Polygon" || subtype === "PolyLine")) {
        subtype = polyToInk(context, annot, subtype === "Polygon");
        convertedPolys++;
      }
      if (!ALLOWED_ANNOTATIONS[part].has(subtype)) {
        forbidden.push(ref);
        continue;
      }
      annot.set(
        PDFName.of("F"),
        PDFNumber.of((annotFlags(context, annot) & ~HIDING_FLAGS) | AnnotFlag.Print),
      );
      if (part === 1 && (numberOf(context, annot, "CA") ?? 1) !== 1) {
        annot.set(PDFName.of("CA"), PDFNumber.of(1));
        madeOpaque++;
      }
      const ap = asDict(context, annot.get(PDFName.of("AP")));
      if (ap) {
        // PDF/A-2 allows only the normal appearance.
        ap.delete(PDFName.of("D"));
        ap.delete(PDFName.of("R"));
      } else if (subtype !== "Popup" && subtype !== "Link") {
        missingAppearance++;
      }
    }
    for (const ref of forbidden) removeRef(annots as NonNullable<typeof annots>, ref);
    removedTypes += forbidden.length;
  });
  if (convertedPolys > 0) {
    ctx.warn({
      code: "PDFA1_POLYGON_AS_INK",
      message: `PDF/A-1 has no polygon annotations; ${convertedPolys} polygon(s) and polyline(s) were written as ink annotations.`,
    });
  }
  if (removedTypes > 0) {
    ctx.warn({
      code: "PDFA_ANNOTATIONS_REMOVED",
      message: `${removedTypes} annotation(s) of a type this PDF/A part does not allow (multimedia, 3D, newer types) were removed.`,
    });
  }
  if (madeOpaque > 0) {
    ctx.warn({
      code: "PDFA1_TRANSPARENCY",
      message: `PDF/A-1 does not allow transparency: ${madeOpaque} annotation(s) from the source were made opaque.`,
    });
  }
  if (missingAppearance > 0) {
    ctx.warn({
      code: "PDFA_SOURCE_ANNOTATION_APPEARANCE",
      message: `${missingAppearance} annotation(s) from the source have no appearance stream, which PDF/A requires.`,
    });
  }
}

/**
 * Rewrites a polygon or polyline as an ink annotation with the same appearance. PDF/A-1 is
 * based on PDF 1.4, which has no polygon annotations.
 *
 * @returns The new subtype.
 */
function polyToInk(context: PDFContext, annot: PDFDict, closed: boolean): string {
  const vertices = numbersOf(context, annot, "Vertices") ?? [];
  const path = closed && vertices.length >= 2 ? [...vertices, vertices[0], vertices[1]] : vertices;
  annot.set(PDFName.of("Subtype"), PDFName.of("Ink"));
  annot.set(PDFName.of("InkList"), context.obj([path]));
  annot.delete(PDFName.of("Vertices"));
  annot.delete(PDFName.of("IC"));
  return "Ink";
}
