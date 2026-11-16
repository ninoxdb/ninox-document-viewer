import { PDFName } from "@cantoo/pdf-lib";
import type { PdfRect, StampAnnotation, StampAppearance } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import type { ExportContext } from "../exportContext";
import type { EmbeddedFont } from "../fontRegistry";
import { layoutSigningLine, type SigningLineLayout } from "../../annotations/signingLine";
import { decodeDataUrl, embedImage } from "../images";
import { registerAppearance, transparencyFor, type AppearanceResources } from "./stream";
import { drawTextLine, fontMetrics, fontResources, textWidth } from "./text";
import type { AppearanceBuild } from "./types";

/** Unrotated stamp box, centred in the annotation rectangle; `bottom` leaves room for a signing line. */
interface StampBox {
  width: number;
  height: number;
  bottom?: number;
}

/**
 * Builds a stamp appearance: an Acrobat-style text stamp, an image, or ink strokes (drawn
 * signatures). Rotation turns the content clockwise around the rectangle centre.
 *
 * `rect` is taken as the axis-aligned box around the rotated stamp, like PDF `/Rect`; the
 * unrotated content box is derived from it.
 *
 * @param ctx - Export context.
 * @param annotation - Stamp annotation.
 * @returns The appearance, or `undefined` when an image stamp is not PNG or JPEG.
 */
export async function buildStampAppearance(
  ctx: ExportContext,
  annotation: StampAnnotation,
): Promise<AppearanceBuild | undefined> {
  const rect = annotation.rect;
  const box = contentBox(rect, annotation.rotation);
  const state = transparencyFor(annotation.opacity, false, ctx.pdfaPart);
  const content = new ContentBuilder();
  const resources: AppearanceResources = state ? { graphicsStates: { GS0: state } } : {};
  if (state) content.graphicsState("GS0");
  const radians = (annotation.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  // Clockwise on screen is a negative angle in PDF's y-up space.
  content
    .save()
    .transform(cos, -sin, sin, cos, (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2)
    .transform(1, 0, 0, 1, -box.width / 2, -box.height / 2);

  const line = annotation.signingLine
    ? await signingLine(ctx, annotation.signingLine, box.width)
    : undefined;
  // A box lower than the line leaves no room, never a negative one (review R3).
  const above = line
    ? { ...box, height: Math.max(0, box.height - line.height), bottom: line.height }
    : box;
  const drawn = await drawContent(ctx, content, resources, annotation.appearance, above);
  if (!drawn) return undefined;
  if (line) drawSigningLine(content, resources, annotation.appearance, box, line);
  content.restore();
  return {
    rect,
    stream: registerAppearance(ctx.doc, rect, content, resources),
    entries: [["Name", PDFName.of(stampName(annotation))]],
  };
}

async function drawContent(
  ctx: ExportContext,
  content: ContentBuilder,
  resources: AppearanceResources,
  appearance: StampAppearance,
  box: StampBox,
): Promise<boolean> {
  switch (appearance.kind) {
    case "text":
      await drawTextStamp(ctx, content, resources, appearance, box);
      return true;
    case "image":
      return drawImageStamp(ctx, content, resources, appearance.dataUrl, box);
    case "ink":
      drawInkStamp(content, appearance, box);
      return true;
  }
}

async function drawTextStamp(
  ctx: ExportContext,
  content: ContentBuilder,
  resources: AppearanceResources,
  appearance: Extract<StampAppearance, { kind: "text" }>,
  box: StampBox,
): Promise<void> {
  const color = hexToRgb(appearance.color);
  const border = Math.max(1.5, box.height / 16);
  content
    .strokeColor(color)
    .lineWidth(border)
    .roundedRect(border / 2, border / 2, box.width - border, box.height - border, box.height / 5)
    .paint(false, true);

  const bold = await ctx.fonts.get("Helvetica", true, false, appearance.label);
  const regular = await ctx.fonts.get("Helvetica", false, false, appearance.subLabel);
  resources.fonts = { ...fontResources("F0", bold), ...fontResources("F1", regular) };
  const padding = border + box.height * 0.12;
  const maxWidth = Math.max(box.width - 2 * padding, 1);
  const label = ctx.fonts.sanitize(bold, appearance.label);
  const sub = ctx.fonts.sanitize(regular, appearance.subLabel ?? "");
  const hasSub = sub.trim() !== "";

  const labelSize = fit(textWidth(bold, label, 1), box.height * (hasSub ? 0.42 : 0.55), maxWidth);
  const labelWidth = textWidth(bold, label, labelSize);
  const capHeight = fontMetrics(bold, labelSize).ascent * 0.7;
  const labelY = hasSub ? box.height * 0.45 : (box.height - capHeight) / 2;
  drawTextLine(content, bold, "F0", labelSize, color, (box.width - labelWidth) / 2, labelY, label);

  if (hasSub) {
    const subSize = fit(textWidth(regular, sub, 1), box.height * 0.2, maxWidth);
    const subWidth = textWidth(regular, sub, subSize);
    drawTextLine(
      content,
      regular,
      "F1",
      subSize,
      color,
      (box.width - subWidth) / 2,
      box.height * 0.17,
      sub,
    );
  }
}

/** Largest size up to `preferred` at which text of `unitWidth` per point fits `maxWidth`. */
function fit(unitWidth: number, preferred: number, maxWidth: number): number {
  return unitWidth > 0 ? Math.min(preferred, maxWidth / unitWidth) : preferred;
}

async function drawImageStamp(
  ctx: ExportContext,
  content: ContentBuilder,
  resources: AppearanceResources,
  dataUrl: string,
  box: StampBox,
): Promise<boolean> {
  const bytes = decodeDataUrl(dataUrl);
  const image = bytes && (await embedImage(ctx.doc, bytes, ctx.pdfaPart === 1));
  if (!image) return false;
  resources.images = { Im0: image.ref };
  content
    .save()
    .transform(box.width, 0, 0, box.height, 0, box.bottom ?? 0)
    .raw("/Im0 Do")
    .restore();
  return true;
}

function drawInkStamp(
  content: ContentBuilder,
  appearance: Extract<StampAppearance, { kind: "ink" }>,
  box: StampBox,
): void {
  // Keep the drawing's proportions and centre it in the box.
  const aspect = appearance.aspectRatio > 0 ? appearance.aspectRatio : box.width / box.height;
  const width = Math.min(box.width, box.height * aspect);
  const height = width / aspect;
  const left = (box.width - width) / 2;
  const bottom = (box.bottom ?? 0) + (box.height - height) / 2;
  content.strokeColor(hexToRgb(appearance.color)).lineWidth(appearance.strokeWidth).roundJoins();
  const strokes = appearance.strokes.filter((stroke) => stroke.length > 0);
  for (const stroke of strokes) {
    const points = stroke.map((p) => ({ x: left + p.x * width, y: bottom + (1 - p.y) * height }));
    content.polyline(points.length === 1 ? [points[0], points[0]] : points, false);
  }
  if (strokes.length > 0) content.paint(false, true);
}

type SigningLine = SigningLineLayout & { font: EmbeddedFont; sanitized: string[] };

/** Lays out a signing line in the regular stamp font (SL4), as `AnnotationShape` does on screen. */
async function signingLine(ctx: ExportContext, text: string, width: number): Promise<SigningLine> {
  const font = await ctx.fonts.get("Helvetica", false, false, text);
  const layout = layoutSigningLine(text, width, (s, size) =>
    textWidth(font, ctx.fonts.sanitize(font, s), size),
  );
  return { ...layout, font, sanitized: layout.lines.map((l) => ctx.fonts.sanitize(font, l)) };
}

/** Draws the signing line centred at the box bottom, in the ink colour (black for images). */
function drawSigningLine(
  content: ContentBuilder,
  resources: AppearanceResources,
  appearance: StampAppearance,
  box: StampBox,
  line: SigningLine,
): void {
  resources.fonts = { ...resources.fonts, ...fontResources("FS", line.font) };
  const color = hexToRgb(appearance.kind === "image" ? "#000000" : appearance.color);
  const leading = line.height / line.lines.length;
  line.sanitized.forEach((text, i) => {
    const x = (box.width - textWidth(line.font, text, line.size)) / 2;
    // Baseline a quarter of the size above the bottom of the line's slot (room for descenders).
    const y = line.height - (i + 1) * leading + line.size * 0.25;
    drawTextLine(content, line.font, "FS", line.size, color, x, y, text);
  });
}

/**
 * Derives the unrotated content box from the rotated bounding box. For angles near 45° the
 * inversion is unstable, so the content is scaled to fit instead.
 *
 * @param rect - Axis-aligned bounding box of the rotated stamp.
 * @param rotation - Clockwise rotation in degrees.
 * @returns Width and height of the stamp before rotation.
 */
export function contentBox(rect: PdfRect, rotation: number): StampBox {
  const outerWidth = rect[2] - rect[0];
  const outerHeight = rect[3] - rect[1];
  const radians = (rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(radians));
  const s = Math.abs(Math.sin(radians));
  const det = c * c - s * s;
  if (Math.abs(det) > 0.1) {
    const width = (outerWidth * c - outerHeight * s) / det;
    const height = (outerHeight * c - outerWidth * s) / det;
    if (width > 0 && height > 0) return { width, height };
  }
  const scale = Math.min(
    outerWidth / (outerWidth * c + outerHeight * s),
    outerHeight / (outerWidth * s + outerHeight * c),
  );
  return { width: outerWidth * scale, height: outerHeight * scale };
}

function stampName(annotation: StampAnnotation): string {
  if (annotation.appearance.kind === "text") {
    const name = annotation.appearance.label.replace(/[^A-Za-z0-9]+/g, "");
    if (name !== "") return name;
  }
  return annotation.isSignature ? "Signature" : "Image";
}
