import { PDFDocument } from "@cantoo/pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { ExportContext, PdfaPart } from "../../../src/lib/export/exportContext";
import { FontRegistry } from "../../../src/lib/export/fontRegistry";
import type { ExportWarning } from "../../../src/lib/export/types";
import { makeExportOptions, makeModel } from "../factories";
import { nodeFontProvider } from "./fonts";

/** An export context on a fresh one-page document, with collected warnings. */
export interface TestContext {
  ctx: ExportContext;
  warnings: ExportWarning[];
}

/**
 * Builds an export context for unit tests of individual export steps.
 *
 * @param pdfaPart - PDF/A part to target.
 * @returns The context and the array warnings are collected in.
 */
export async function makeTestContext(pdfaPart: PdfaPart = undefined): Promise<TestContext> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit);
  const page = doc.addPage([595.28, 841.89]);
  const model = makeModel();
  const warnings: ExportWarning[] = [];
  const warn = (w: ExportWarning) => warnings.push(w);
  const output = { model: model.pages[0], page };
  return {
    warnings,
    ctx: {
      doc,
      model,
      options: makeExportOptions(),
      pdfaPart,
      fonts: new FontRegistry(doc, nodeFontProvider(), warn),
      warn,
      outputPages: [output],
      pageById: new Map([[model.pages[0].id, output]]),
    },
  };
}
