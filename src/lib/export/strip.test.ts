// @vitest-environment node
import { PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildAnnotatedPdf,
  buildFormPdf,
  loadedSource,
} from "../../../tests/fixtures/export/builders";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { parsePdfjsId } from "./pdfObjects";
import { stripImported } from "./strip";

function refs(...ids: string[]): Set<PDFRef> {
  return new Set(ids.map((id) => parsePdfjsId(id) as PDFRef));
}

describe("stripImported", () => {
  it("removes imported annotations together with their popups", async () => {
    const annotated = await buildAnnotatedPdf();
    const doc = await PDFDocument.load(annotated.bytes);
    stripImported(
      loadedSource(doc, { importedRefs: refs(annotated.squareId, annotated.noteId) }),
      new Set(),
    );
    expect(annotDicts(doc, 0).map(subtypeOf)).toEqual(["Link"]);
  });

  it("removes popups whose parent was removed even without /Popup", async () => {
    const annotated = await buildAnnotatedPdf();
    const doc = await PDFDocument.load(annotated.bytes);
    annotDicts(doc, 0)[0].delete(PDFName.of("Popup"));
    stripImported(loadedSource(doc, { importedRefs: refs(annotated.squareId) }), new Set());
    expect(annotDicts(doc, 0).map(subtypeOf)).toEqual(["Text", "Link"]);
  });

  it("keeps widgets the model still holds", async () => {
    const form = await buildFormPdf();
    const doc = await PDFDocument.load(form.bytes);
    const all = Object.values(form.widgetIds).flat();
    stripImported(loadedSource(doc, { importedRefs: refs(...all) }), refs(form.widgetIds.name[0]));
    expect(annotDicts(doc, 0)).toHaveLength(1);
  });

  it("does nothing without imported ids", async () => {
    const annotated = await buildAnnotatedPdf();
    const doc = await PDFDocument.load(annotated.bytes);
    doc.addPage();
    stripImported(loadedSource(doc), new Set());
    expect(annotDicts(doc, 0)).toHaveLength(4);
    stripImported(loadedSource(doc, { importedRefs: refs("999R") }), new Set());
    expect(annotDicts(doc, 0)).toHaveLength(4);
  });
});
