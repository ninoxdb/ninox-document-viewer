import type { PDFDict } from "@cantoo/pdf-lib";
import type { ExportContext } from "../exportContext";

/**
 * Builds a border style dictionary (`/BS`).
 *
 * @param ctx - Export context.
 * @param width - Border or line width.
 * @param dash - Dash pattern; empty for solid.
 * @returns The `/BS` dictionary.
 */
export function borderStyle(ctx: ExportContext, width: number, dash: readonly number[]): PDFDict {
  const dashed = dash.length > 0 && dash.some((d) => d > 0);
  return ctx.doc.context.obj({
    Type: "Border",
    W: Math.max(width, 0),
    S: dashed ? "D" : "S",
    ...(dashed ? { D: [...dash] } : {}),
  });
}
