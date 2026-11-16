import type { InkAnnotation } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import type { ExportContext } from "../exportContext";
import { boundsOf, unionRect } from "./geometry";
import { borderStyle } from "./border";
import { registerAppearance, transparencyFor } from "./stream";
import type { AppearanceBuild } from "./types";

/**
 * Builds a free-hand drawing appearance with round caps and joins, like a pen stroke.
 *
 * @param ctx - Export context.
 * @param annotation - Ink annotation.
 * @returns Appearance, rectangle, `/InkList` and `/BS`.
 */
export function buildInkAppearance(ctx: ExportContext, annotation: InkAnnotation): AppearanceBuild {
  const strokes = annotation.strokes.filter((stroke) => stroke.length > 0);
  const points = strokes.flat();
  const width = Math.max(annotation.strokeWidth, 0);
  const rect =
    points.length > 0
      ? unionRect(annotation.rect, boundsOf(points, width / 2 + 1))
      : annotation.rect;
  const state = transparencyFor(annotation.opacity, false, ctx.pdfaPart);
  const content = new ContentBuilder();
  if (state) content.graphicsState("GS0");
  content.strokeColor(hexToRgb(annotation.color)).lineWidth(width).roundJoins();
  for (const stroke of strokes) {
    // A single point still has to show up: a zero-length segment with round caps is a dot.
    content.polyline(stroke.length === 1 ? [stroke[0], stroke[0]] : stroke, false);
  }
  if (strokes.length > 0) content.paint(false, true);
  const { context } = ctx.doc;
  return {
    rect,
    stream: registerAppearance(
      ctx.doc,
      rect,
      content,
      state ? { graphicsStates: { GS0: state } } : {},
    ),
    entries: [
      ["InkList", context.obj(strokes.map((stroke) => stroke.flatMap((p) => [p.x, p.y])))],
      ["BS", borderStyle(ctx, width, [])],
    ],
  };
}
