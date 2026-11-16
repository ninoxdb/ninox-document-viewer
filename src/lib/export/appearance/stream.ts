import { PDFName, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { PdfRect } from "../../model/types";
import type { ContentBuilder } from "../content";
import type { PdfaPart } from "../exportContext";

/** Transparency settings of an ExtGState resource. */
export interface GraphicsStateSpec {
  opacity: number;
  multiply: boolean;
}

/** Named resources an appearance stream uses. */
export interface AppearanceResources {
  fonts?: Record<string, PDFRef>;
  images?: Record<string, PDFRef>;
  graphicsStates?: Record<string, GraphicsStateSpec>;
}

/**
 * Registers a form XObject used as an annotation appearance (`/AP /N`).
 *
 * The bounding box is the annotation rectangle in page space with an identity matrix, so the
 * appearance is drawn exactly where its content says and viewers apply no scaling.
 *
 * @param doc - Output document.
 * @param bbox - Bounding box; for annotations equal to `/Rect`.
 * @param content - Content stream operators.
 * @param resources - Fonts, images and graphics states the content names.
 * @returns Reference to the registered stream.
 */
export function registerAppearance(
  doc: PDFDocument,
  bbox: PdfRect,
  content: ContentBuilder,
  resources: AppearanceResources = {},
): PDFRef {
  const { context } = doc;
  const resourceDict = context.obj({});
  if (resources.fonts) resourceDict.set(PDFName.of("Font"), context.obj(resources.fonts));
  if (resources.images) resourceDict.set(PDFName.of("XObject"), context.obj(resources.images));
  if (resources.graphicsStates) {
    const states = context.obj({});
    for (const [name, spec] of Object.entries(resources.graphicsStates)) {
      states.set(
        PDFName.of(name),
        context.obj({
          Type: "ExtGState",
          CA: spec.opacity,
          ca: spec.opacity,
          ...(spec.multiply ? { BM: "Multiply" } : {}),
        }),
      );
    }
    resourceDict.set(PDFName.of("ExtGState"), states);
  }
  const stream = context.flateStream(content.toString(), {
    Type: "XObject",
    Subtype: "Form",
    FormType: 1,
    BBox: [...bbox],
    Matrix: [1, 0, 0, 1, 0, 0],
    Resources: resourceDict,
  });
  return context.register(stream);
}

/**
 * Decides whether an appearance needs a transparency graphics state.
 *
 * @param opacity - Annotation opacity 0..1.
 * @param multiply - Multiply blending requested (highlights).
 * @param pdfaPart - Targeted PDF/A part; PDF/A-1 forbids transparency entirely.
 * @returns The graphics state to use, or `undefined` for opaque normal painting.
 */
export function transparencyFor(
  opacity: number,
  multiply: boolean,
  pdfaPart: PdfaPart,
): GraphicsStateSpec | undefined {
  if (pdfaPart === 1) return undefined;
  const clamped = Math.min(Math.max(opacity, 0), 1);
  if (clamped >= 1 && !multiply) return undefined;
  return { opacity: clamped, multiply };
}
