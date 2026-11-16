import type { LineAnnotation, Point } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import type { ExportContext } from "../exportContext";
import { borderStyle } from "./border";
import { boundsOf, unionRect } from "./geometry";
import { drawLineEnding, endingSize } from "./lineEndings";
import { registerAppearance, transparencyFor } from "./stream";
import type { AppearanceBuild } from "./types";

/**
 * Builds a straight line appearance with optional dash pattern and line endings at both ends.
 * Endings are always drawn solid; a dashed arrow head is unreadable.
 *
 * @param ctx - Export context.
 * @param annotation - Line annotation.
 * @returns Appearance, rectangle, `/L`, `/LE`, `/BS` and `/IC`.
 */
export function buildLineAppearance(
  ctx: ExportContext,
  annotation: LineAnnotation,
): AppearanceBuild {
  const { start, end } = annotation;
  const width = Math.max(annotation.strokeWidth, 0);
  const state = transparencyFor(annotation.opacity, false, ctx.pdfaPart);
  const content = new ContentBuilder();
  if (state) content.graphicsState("GS0");
  content.strokeColor(hexToRgb(annotation.color)).lineWidth(width);
  if (annotation.fillColor !== null) content.fillColor(hexToRgb(annotation.fillColor));
  content.dash(annotation.dash).moveTo(start).lineTo(end).paint(false, true).dash([]);

  const forward = unit({ x: end.x - start.x, y: end.y - start.y });
  const backward = { x: -forward.x, y: -forward.y };
  const style = { filled: annotation.fillColor !== null };
  const size = endingSize(width);
  const drawn: Point[] = [
    start,
    end,
    ...drawLineEnding(content, annotation.lineStart, start, backward, size, style),
    ...drawLineEnding(content, annotation.lineEnd, end, forward, size, style),
  ];
  const rect = unionRect(annotation.rect, boundsOf(drawn, width + 1));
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
      ["L", context.obj([start.x, start.y, end.x, end.y])],
      ["LE", context.obj([annotation.lineStart, annotation.lineEnd])],
      ["BS", borderStyle(ctx, width, annotation.dash)],
      ...(annotation.fillColor === null
        ? []
        : ([
            ["IC", context.obj([...hexToRgb(annotation.fillColor)])],
          ] as AppearanceBuild["entries"])),
    ],
  };
}

function unit(v: Point): Point {
  const length = Math.hypot(v.x, v.y);
  return length === 0 ? { x: 1, y: 0 } : { x: v.x / length, y: v.y / length };
}
