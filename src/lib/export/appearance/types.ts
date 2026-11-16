import type { PDFObject, PDFRef } from "@cantoo/pdf-lib";
import type { PdfRect } from "../../model/types";

/** Result of building an annotation's appearance. */
export interface AppearanceBuild {
  /** Final `/Rect`: the model rectangle grown to contain everything drawn. */
  rect: PdfRect;
  /** The normal appearance stream (`/AP /N`). */
  stream: PDFRef;
  /** Type-specific dictionary entries such as `/QuadPoints` or `/InkList`. */
  entries: [string, PDFObject][];
}
