import type { Point, TextMarkupAnnotation } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import type { ExportContext } from "../exportContext";
import { boundsOf, distance, lerp, quadsOf, unionRect } from "./geometry";
import { registerAppearance, transparencyFor } from "./stream";
import type { AppearanceBuild } from "./types";

type Quad = ReturnType<typeof quadsOf>[number];

/**
 * Builds highlight, underline, strike-out and squiggly appearances from quad points.
 *
 * Highlights use Multiply blending so the text stays readable. PDF/A-1 forbids blending and
 * transparency; there the highlight is drawn as an outline instead of an opaque box that would
 * hide the text.
 *
 * @param ctx - Export context.
 * @param annotation - Text markup annotation.
 * @returns Appearance, rectangle and `/QuadPoints`.
 */
export function buildMarkupAppearance(
  ctx: ExportContext,
  annotation: TextMarkupAnnotation,
): AppearanceBuild {
  const quads = quadsOf(annotation.quadPoints);
  const points = quads.flatMap((q) => [q.tl, q.tr, q.bl, q.br]);
  const rect =
    points.length > 0 ? unionRect(annotation.rect, boundsOf(points, 1)) : annotation.rect;
  const color = hexToRgb(annotation.color);
  const isHighlight = annotation.type === "highlight";
  const state = transparencyFor(annotation.opacity, isHighlight, ctx.pdfaPart);
  const content = new ContentBuilder();
  if (state) content.graphicsState("GS0");

  for (const quad of quads) {
    const height = distance(quad.tl, quad.bl);
    if (isHighlight) {
      drawHighlight(content, quad, color, ctx.pdfaPart === 1);
    } else if (annotation.type === "squiggly") {
      drawSquiggle(content, quad, height, color);
    } else {
      const at = annotation.type === "underline" ? 0.08 : 0.45;
      content
        .strokeColor(color)
        .lineWidth(Math.max(0.75, height / 14))
        .moveTo(lerp(quad.bl, quad.tl, at))
        .lineTo(lerp(quad.br, quad.tr, at))
        .paint(false, true);
    }
  }
  const stream = registerAppearance(ctx.doc, rect, content, {
    ...(state ? { graphicsStates: { GS0: state } } : {}),
  });
  return {
    rect,
    stream,
    entries: [["QuadPoints", ctx.doc.context.obj([...annotation.quadPoints])]],
  };
}

function drawHighlight(
  content: ContentBuilder,
  quad: Quad,
  color: readonly [number, number, number],
  outlineOnly: boolean,
): void {
  const path = [quad.tl, quad.tr, quad.br, quad.bl];
  if (outlineOnly) {
    content.strokeColor(color).lineWidth(1).polyline(path, true).paint(false, true);
  } else {
    content.fillColor(color).polyline(path, true).paint(true, false);
  }
}

function drawSquiggle(
  content: ContentBuilder,
  quad: Quad,
  height: number,
  color: readonly [number, number, number],
): void {
  const start = lerp(quad.bl, quad.tl, 0.02);
  const end = lerp(quad.br, quad.tr, 0.02);
  const length = distance(start, end);
  const amplitude = Math.max(1, height / 10);
  const step = amplitude * 1.5;
  const count = Math.max(2, Math.round(length / step));
  // Unit vector pointing from the text baseline towards the top of the quad.
  const up = unit({ x: quad.tl.x - quad.bl.x, y: quad.tl.y - quad.bl.y });
  const points: Point[] = [];
  for (let i = 0; i <= count; i++) {
    const base = lerp(start, end, i / count);
    const offset = i % 2 === 0 ? 0 : amplitude;
    points.push({ x: base.x + up.x * offset, y: base.y + up.y * offset });
  }
  content
    .strokeColor(color)
    .lineWidth(Math.max(0.5, height / 18))
    .polyline(points, false)
    .paint(false, true);
}

function unit(v: Point): Point {
  const length = Math.hypot(v.x, v.y);
  return length === 0 ? { x: 0, y: 1 } : { x: v.x / length, y: v.y / length };
}
