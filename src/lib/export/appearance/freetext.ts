import { PDFHexString, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { leaderPoints, outerRect } from "../../annotations/ops";
import type { FontFamily, FreeTextAnnotation } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder, pdfNumber } from "../content";
import type { ExportContext } from "../exportContext";
import { borderStyle } from "./border";
import { insetRect } from "./geometry";
import { drawLineEnding, endingSize } from "./lineEndings";
import { registerAppearance, transparencyFor } from "./stream";
import { drawTextLine, fontMetrics, fontResources, LINE_HEIGHT, textWidth, wrapText } from "./text";
import type { AppearanceBuild } from "./types";

/** Conventional `/DA` font names so other editors pick a matching standard font. */
const DA_FONT: Record<FontFamily, string> = { Helvetica: "Helv", Times: "TiRo", Courier: "Cour" };

const ALIGNMENT = { left: 0, center: 1, right: 2 } as const;

/** Space between border and text, as in common editors. */
const TEXT_PADDING = 2;

/**
 * Builds a text box appearance: optional fill and border, word-wrapped text clipped to the box.
 *
 * `/DA`, `/DS` and `/Q` describe the style for editors that rebuild the appearance.
 *
 * @param ctx - Export context.
 * @param annotation - Free text annotation.
 * @returns Appearance and style entries.
 */
export async function buildFreeTextAppearance(
  ctx: ExportContext,
  annotation: FreeTextAnnotation,
): Promise<AppearanceBuild> {
  const { font: style } = annotation;
  const size = style.size > 0 ? style.size : 12;
  const font = await ctx.fonts.get(style.family, style.bold, style.italic, annotation.text);
  const rect = annotation.rect;
  const borderWidth = Math.max(annotation.borderWidth, 0);
  const state = transparencyFor(annotation.opacity, false, ctx.pdfaPart);
  const textColor = hexToRgb(annotation.textColor);

  const content = new ContentBuilder();
  if (state) content.graphicsState("GS0");
  const [bx1, by1, bx2, by2] = insetRect(rect, borderWidth / 2);
  if (annotation.fillColor !== null || borderWidth > 0) {
    content.lineWidth(borderWidth).strokeColor(hexToRgb(annotation.color));
    if (annotation.fillColor !== null) content.fillColor(hexToRgb(annotation.fillColor));
    content
      .rect(bx1, by1, bx2 - bx1, by2 - by1)
      .paint(annotation.fillColor !== null, borderWidth > 0);
  }

  const [x1, y1, x2, y2] = insetRect(rect, borderWidth + TEXT_PADDING);
  const text = ctx.fonts.sanitize(font, annotation.text);
  const measure = (s: string) => textWidth(font, s, size);
  const lines = wrapText(text, x2 - x1, measure);
  const { ascent, height } = fontMetrics(font, size);
  const lineHeight = size * LINE_HEIGHT;
  // Baseline inside a CSS line box: half the leading above, then the ascent.
  const baselineOffset = (lineHeight - height) / 2 + ascent;
  content
    .save()
    .rect(x1, y1, x2 - x1, y2 - y1)
    .clip();
  lines.forEach((line, i) => {
    const width = measure(line);
    const x =
      annotation.align === "center"
        ? x1 + (x2 - x1 - width) / 2
        : annotation.align === "right"
          ? x2 - width
          : x1;
    drawTextLine(
      content,
      font,
      "F0",
      size,
      textColor,
      x,
      y2 - baselineOffset - i * lineHeight,
      line,
    );
  });
  content.restore();
  if (annotation.callout) drawLeader(content, annotation);

  const { context } = ctx.doc;
  const colorText = textColor.map(pdfNumber).join(" ");
  const css = `font: ${style.bold ? "bold " : ""}${style.italic ? "italic " : ""}${pdfNumber(size)}pt ${style.family}; text-align:${annotation.align}; color:${annotation.textColor}`;
  // A callout's line colour goes into /DA (RG) and its fill into /IC, so the import reads both back
  // (AP2.6). shortcut: plain text boxes still write the border as /C, which reads back as fill.
  const stroke = annotation.callout
    ? `${hexToRgb(annotation.color).map(pdfNumber).join(" ")} RG `
    : "";
  const entries: AppearanceBuild["entries"] = [
    [
      "DA",
      PDFString.of(`${stroke}${colorText} rg /${DA_FONT[style.family]} ${pdfNumber(size)} Tf`),
    ],
    ["DS", PDFHexString.fromText(css)],
    ["Q", PDFNumber.of(ALIGNMENT[annotation.align])],
    ["BS", borderStyle(ctx, borderWidth, [])],
  ];
  if (annotation.fillColor !== null) {
    entries.push(["IC", context.obj([...hexToRgb(annotation.fillColor)])]);
  }
  const { callout } = annotation;
  if (callout) {
    if (annotation.fillColor === null) entries.push(["IC", context.obj([])]);
    entries.push(
      ["IT", PDFName.of("FreeTextCallout")],
      ["CL", context.obj(leaderPoints(callout).flatMap((p) => [p.x, p.y]))],
      ["LE", PDFName.of(callout.lineEnd)],
      ["RD", context.obj(callout.rd)],
    );
  }
  const outer = outerRect(annotation);
  return {
    rect: outer,
    stream: registerAppearance(ctx.doc, outer, content, {
      fonts: fontResources("F0", font),
      ...(state ? { graphicsStates: { GS0: state } } : {}),
    }),
    entries,
  };
}

/** The callout's leader line from the box to the tip, with its line ending at the tip (AP2.4). */
function drawLeader(content: ContentBuilder, annotation: FreeTextAnnotation): void {
  const points = leaderPoints(annotation.callout!);
  const width = Math.max(annotation.borderWidth, 1);
  const [tip, next] = points;
  const length = Math.hypot(tip.x - next.x, tip.y - next.y) || 1;
  const direction = { x: (tip.x - next.x) / length, y: (tip.y - next.y) / length };
  content.strokeColor(hexToRgb(annotation.color)).lineWidth(width).polyline(points, false);
  content.paint(false, true);
  drawLineEnding(content, annotation.callout!.lineEnd, tip, direction, endingSize(width), {
    filled: false,
  });
}
