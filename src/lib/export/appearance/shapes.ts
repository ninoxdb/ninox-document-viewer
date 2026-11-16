import type { PolyAnnotation, ShapeAnnotation } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import type { ExportContext } from "../exportContext";
import { borderStyle } from "./border";
import { boundsOf, insetRect, unionRect } from "./geometry";
import { registerAppearance, transparencyFor } from "./stream";
import type { AppearanceBuild } from "./types";

/**
 * Builds rectangle (`square`) and ellipse (`circle`) appearances. The shape is inset by half
 * the stroke width so the stroke stays inside `/Rect`, as Acrobat draws it.
 *
 * @param ctx - Export context.
 * @param annotation - Square or circle annotation.
 * @returns Appearance, `/BS` and `/IC`.
 */
export function buildShapeAppearance(
  ctx: ExportContext,
  annotation: ShapeAnnotation,
): AppearanceBuild {
  const width = Math.max(annotation.strokeWidth, 0);
  const rect = annotation.rect;
  const [x1, y1, x2, y2] = insetRect(rect, width / 2);
  const content = styled(ctx, annotation, width);
  if (annotation.type === "square") content.rect(x1, y1, x2 - x1, y2 - y1);
  else content.ellipse(x1, y1, x2 - x1, y2 - y1);
  content.paint(annotation.fillColor !== null, width > 0);
  return finish(ctx, annotation, rect, content, width, []);
}

/**
 * Builds polygon and polyline appearances. Only polygons are filled.
 *
 * @param ctx - Export context.
 * @param annotation - Polygon or polyline annotation.
 * @returns Appearance, rectangle, `/Vertices`, `/BS` and `/IC`.
 */
export function buildPolyAppearance(
  ctx: ExportContext,
  annotation: PolyAnnotation,
): AppearanceBuild {
  const width = Math.max(annotation.strokeWidth, 0);
  const vertices = annotation.vertices;
  const rect =
    vertices.length > 0
      ? unionRect(annotation.rect, boundsOf(vertices, width / 2 + 1))
      : annotation.rect;
  const closed = annotation.type === "polygon";
  const content = styled(ctx, annotation, width);
  if (vertices.length > 0) {
    content.polyline(vertices, closed).paint(closed && annotation.fillColor !== null, width > 0);
  }
  const vertexArray = ctx.doc.context.obj(vertices.flatMap((p) => [p.x, p.y]));
  return finish(ctx, annotation, rect, content, width, [["Vertices", vertexArray]]);
}

function styled(
  ctx: ExportContext,
  annotation: ShapeAnnotation | PolyAnnotation,
  width: number,
): ContentBuilder {
  const content = new ContentBuilder();
  if (transparencyFor(annotation.opacity, false, ctx.pdfaPart)) content.graphicsState("GS0");
  content.strokeColor(hexToRgb(annotation.color)).lineWidth(width).dash(annotation.dash);
  if (annotation.fillColor !== null) content.fillColor(hexToRgb(annotation.fillColor));
  return content;
}

function finish(
  ctx: ExportContext,
  annotation: ShapeAnnotation | PolyAnnotation,
  rect: AppearanceBuild["rect"],
  content: ContentBuilder,
  width: number,
  entries: AppearanceBuild["entries"],
): AppearanceBuild {
  const state = transparencyFor(annotation.opacity, false, ctx.pdfaPart);
  const { context } = ctx.doc;
  const fill =
    annotation.fillColor === null ? [] : [["IC", context.obj([...hexToRgb(annotation.fillColor)])]];
  return {
    rect,
    stream: registerAppearance(
      ctx.doc,
      rect,
      content,
      state ? { graphicsStates: { GS0: state } } : {},
    ),
    entries: [
      ...entries,
      ["BS", borderStyle(ctx, width, annotation.dash)],
      ...(fill as AppearanceBuild["entries"]),
    ],
  };
}
