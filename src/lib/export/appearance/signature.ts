import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import type { FormWidget } from "../../model/types";
import { hexToRgb } from "../color";
import { ContentBuilder } from "../content";
import { registerAppearance } from "./stream";

/**
 * Appearance of an unsigned signature field: background and border from the widget, in widget
 * space (origin at the lower-left corner of the field).
 *
 * @param doc - Output document.
 * @param widget - Model widget.
 * @returns Reference to the appearance stream.
 */
export function signatureAppearance(doc: PDFDocument, widget: FormWidget): PDFRef {
  const width = widget.rect[2] - widget.rect[0];
  const height = widget.rect[3] - widget.rect[1];
  const content = new ContentBuilder();
  if (widget.backgroundColor) {
    content
      .fillColor(hexToRgb(widget.backgroundColor))
      .rect(0, 0, width, height)
      .paint(true, false);
  }
  if (widget.borderColor) {
    content
      .strokeColor(hexToRgb(widget.borderColor))
      .lineWidth(1)
      .rect(0.5, 0.5, width - 1, height - 1)
      .paint(false, true);
  }
  return registerAppearance(doc, [0, 0, width, height], content);
}
