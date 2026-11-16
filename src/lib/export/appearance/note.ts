import { PDFBool, PDFName } from "@cantoo/pdf-lib";
import type { NoteAnnotation, NoteIcon } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import type { ExportContext } from "../exportContext";
import { registerAppearance, transparencyFor } from "./stream";
import type { AppearanceBuild } from "./types";

/** Icons are designed on a 20 × 20 grid, the size Acrobat uses for note icons. */
const GRID = 20;

const OUTLINE = [0, 0, 0] as const;

/**
 * Builds a sticky note appearance: the icon named by `/Name`, filled with the note colour and
 * outlined in black, drawn with paths only so no font is needed.
 *
 * @param ctx - Export context.
 * @param annotation - Note annotation.
 * @returns Appearance, `/Name` and `/Open`.
 */
export function buildNoteAppearance(
  ctx: ExportContext,
  annotation: NoteAnnotation,
): AppearanceBuild {
  const rect = annotation.rect;
  const scale = Math.min(rect[2] - rect[0], rect[3] - rect[1]) / GRID;
  const state = transparencyFor(annotation.opacity, false, ctx.pdfaPart);
  const content = new ContentBuilder();
  if (state) content.graphicsState("GS0");
  content
    .save()
    .transform(scale, 0, 0, scale, rect[0], rect[3] - GRID * scale)
    .fillColor(hexToRgb(annotation.color))
    .strokeColor(OUTLINE)
    .lineWidth(0.8)
    .raw("1 j");
  drawIcon(content, annotation.icon);
  content.restore();
  return {
    rect,
    stream: registerAppearance(
      ctx.doc,
      rect,
      content,
      state ? { graphicsStates: { GS0: state } } : {},
    ),
    entries: [
      ["Name", PDFName.of(annotation.icon)],
      ["Open", PDFBool.False],
    ],
  };
}

function drawIcon(c: ContentBuilder, icon: NoteIcon): void {
  switch (icon) {
    case "Comment":
      c.raw(
        "4 19 m 16 19 l 17.66 19 19 17.66 19 16 c 19 8 l 19 6.34 17.66 5 16 5 c 10 5 l 4 1 l 6 5 l 4 5 l 2.34 5 1 6.34 1 8 c 1 16 l 1 17.66 2.34 19 4 19 c h B",
      );
      return textLines(c, [15, 12, 9], 5, 15);
    case "Note":
      c.raw("3 1 m 3 19 l 13 19 l 17 15 l 17 1 l h B");
      c.raw("13 19 m 13 15 l 17 15 l S");
      return textLines(c, [12, 9, 6], 6, 14);
    case "Help":
      c.ellipse(1, 1, 18, 18).paint(true, true);
      c.save()
        .lineWidth(2)
        .raw("7 13 m 7 15.2 8.5 16 10 16 c 11.6 16 13 15 13 13.4 c 13 11.4 10 11.2 10 8.5 c S")
        .restore();
      return void c.fillColor(OUTLINE).ellipse(9, 3.5, 2, 2).paint(true, false);
    case "Insert":
      return void c.raw("2 2 m 10 18 l 18 2 l 14 2 l 10 10 l 6 2 l h B");
    case "Key":
      c.ellipse(1.5, 7, 9, 9).paint(true, true);
      c.raw(
        "10.5 13 m 18.5 13 l 18.5 9 l 16.5 9 l 16.5 11 l 14.5 11 l 14.5 9 l 12.5 9 l 12.5 11 l 10.5 11 l h B",
      );
      return void c.fillColor([1, 1, 1]).ellipse(4, 10, 3, 3).paint(true, true);
    case "NewParagraph":
      c.raw("10 19 m 17 11 l 3 11 l h B");
      return void c
        .save()
        .lineWidth(1.4)
        .raw("4 2 m 4 9 l 8 2 l 8 9 l S 11 2 m 11 9 l 14 9 l 16.2 9 16.2 5.5 14 5.5 c 11 5.5 l S")
        .restore();
    case "Paragraph":
      return void c.raw(
        "9 18 m 16 18 l 16 16.5 l 14.5 16.5 l 14.5 2 l 13 2 l 13 16.5 l 11.5 16.5 l 11.5 2 l 10 2 l 10 10 l 5.5 10 4.5 18 9 18 c h B",
      );
  }
}

function textLines(c: ContentBuilder, ys: number[], x1: number, x2: number): void {
  for (const y of ys) c.moveTo({ x: x1, y }).lineTo({ x: x2, y });
  c.paint(false, true);
}
