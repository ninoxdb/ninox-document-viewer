import type { Annotation } from "../../model/types";
import type { ExportContext } from "../exportContext";
import { buildCaretAppearance } from "./caret";
import { buildFreeTextAppearance } from "./freetext";
import { buildInkAppearance } from "./ink";
import { buildLineAppearance } from "./line";
import { buildMarkupAppearance } from "./markup";
import { buildNoteAppearance } from "./note";
import { buildPolyAppearance, buildShapeAppearance } from "./shapes";
import { buildStampAppearance } from "./stamp";
import type { AppearanceBuild } from "./types";

/** PDF `/Subtype` for each model annotation type. */
export const SUBTYPES: Record<Annotation["type"], string> = {
  highlight: "Highlight",
  underline: "Underline",
  strikeout: "StrikeOut",
  squiggly: "Squiggly",
  ink: "Ink",
  line: "Line",
  square: "Square",
  circle: "Circle",
  polygon: "Polygon",
  polyline: "PolyLine",
  freetext: "FreeText",
  note: "Text",
  stamp: "Stamp",
  caret: "Caret",
};

/**
 * Builds the appearance of any model annotation.
 *
 * @param ctx - Export context.
 * @param annotation - Model annotation.
 * @returns The appearance, or `undefined` when it cannot be drawn (unsupported stamp image).
 */
export async function buildAppearance(
  ctx: ExportContext,
  annotation: Annotation,
): Promise<AppearanceBuild | undefined> {
  switch (annotation.type) {
    case "highlight":
    case "underline":
    case "strikeout":
    case "squiggly":
      return buildMarkupAppearance(ctx, annotation);
    case "ink":
      return buildInkAppearance(ctx, annotation);
    case "line":
      return buildLineAppearance(ctx, annotation);
    case "square":
    case "circle":
      return buildShapeAppearance(ctx, annotation);
    case "polygon":
    case "polyline":
      return buildPolyAppearance(ctx, annotation);
    case "freetext":
      return buildFreeTextAppearance(ctx, annotation);
    case "note":
      return buildNoteAppearance(ctx, annotation);
    case "stamp":
      return buildStampAppearance(ctx, annotation);
    case "caret":
      return buildCaretAppearance(ctx, annotation);
  }
}
