import { PDFName } from "@cantoo/pdf-lib";
import type { CaretAnnotation } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import type { ExportContext } from "../exportContext";
import { registerAppearance, transparencyFor } from "./stream";
import type { AppearanceBuild } from "./types";

/**
 * Builds a caret (^) appearance inside `rect` minus `/RD` (AP3.4).
 * shortcut: `/Sy /P` draws the same caret without a paragraph sign; add the glyph if users miss it.
 *
 * @param ctx - Export context.
 * @param annotation - Caret annotation.
 * @returns Appearance plus `/Sy` and `/RD`.
 */
export function buildCaretAppearance(
  ctx: ExportContext,
  annotation: CaretAnnotation,
): AppearanceBuild {
  const [l, t, r, b] = annotation.rd;
  const [x1, y1, x2, y2] = annotation.rect;
  const [left, bottom, right, top] = [x1 + l, y1 + b, x2 - r, y2 - t];
  const middle = (left + right) / 2;
  const state = transparencyFor(annotation.opacity, false, ctx.pdfaPart);
  const content = new ContentBuilder();
  if (state) content.graphicsState("GS0");
  content
    .fillColor(hexToRgb(annotation.color))
    .polyline(
      [
        { x: left, y: bottom },
        { x: middle, y: top },
        { x: right, y: bottom },
        { x: middle, y: bottom + (top - bottom) * 0.4 },
      ],
      true,
    )
    .paint(true, false);
  const { context } = ctx.doc;
  return {
    rect: annotation.rect,
    stream: registerAppearance(
      ctx.doc,
      annotation.rect,
      content,
      state ? { graphicsStates: { GS0: state } } : {},
    ),
    entries: [
      ["Sy", PDFName.of(annotation.symbol)],
      ["RD", context.obj(annotation.rd)],
    ],
  };
}
