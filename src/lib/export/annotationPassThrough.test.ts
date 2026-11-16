// @vitest-environment node
// pdf.js runs with its fake worker in Node; jsdom would make it try a real Worker.
/**
 * spec-hardening D-5: the importer keeps the allowlisted pass-through keys `/RC`, `/IT` and `/RD`
 * of an annotation in its opaque `pdfExtras`, and the export writes them back verbatim unless the
 * annotation's text or style was edited (then the appearance is regenerated and `/RC` dropped).
 * Runs the same import → export path as the viewer: pdf.js items + pdf-lib extras → model →
 * `buildPdf` on the opened file.
 */
import {
  PDFArray,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  type PDFDict,
} from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { ACROBAT, buildAcrobatNotesPdf } from "../../../tests/fixtures/dataSafetyPdfs";
import { pdfPage } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { annotDicts } from "../../../tests/fixtures/export/inspect";
import { makeExportOptions, makeModel, makeSource } from "../../../tests/fixtures/factories";
import { updateAnnotation } from "../model/mutations";
import type { Annotation, DocumentModel } from "../model/types";
import { importPageAnnotations, readAnnotationExtras } from "../pdf/importAnnotations";
import { buildPdf } from "./buildPdf";

const page = pdfPage("page-1", "main", 0, { width: 600, height: 800 });

async function pdfJsItems(bytes: Uint8Array): Promise<unknown[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    return await (await (await task.promise).getPage(1)).getAnnotations();
  } finally {
    await task.destroy();
  }
}

/** Imports page 0 of the Acrobat fixture like the viewer does on open. */
async function openFixture() {
  const bytes = await buildAcrobatNotesPdf();
  const imported = importPageAnnotations(
    await pdfJsItems(bytes),
    page.id,
    page,
    await readAnnotationExtras(bytes),
  );
  const model = makeModel({ pages: [page], annotations: imported.annotations });
  const source = makeSource(bytes, { importedIds: imported.importedIds });
  return { model, source };
}

async function exportModel(model: DocumentModel, source: ReturnType<typeof makeSource>) {
  const { bytes } = await buildPdf(
    model,
    new Map([["main", source]]),
    makeExportOptions(),
    nodeFontProvider(),
  );
  return PDFDocument.load(bytes, { updateMetadata: false });
}

function byNm(doc: PDFDocument, nm: string): PDFDict {
  const dict = annotDicts(doc, 0).find((d) => {
    const value = d.lookup(PDFName.of("NM"));
    return (
      (value instanceof PDFString || value instanceof PDFHexString) && value.decodeText() === nm
    );
  });
  if (!dict) throw new Error(`No annotation /NM ${nm} in the output`);
  return dict;
}

function text(dict: PDFDict, key: string): string | undefined {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

describe("pass-through annotation keys (D-5)", () => {
  it("control: the fixture's note, square and free text are imported with their /NM ids", async () => {
    const { model } = await openFixture();

    expect(model.annotations.map((a) => a.id).sort()).toEqual(
      [ACROBAT.freeTextNm, ACROBAT.noteNm, ACROBAT.squareNm].sort(),
    );
  });

  it("keeps the pass-through keys in the annotation's pdfExtras", async () => {
    const { model } = await openFixture();
    const note = model.annotations.find((a) => a.id === ACROBAT.noteNm) as Annotation & {
      pdfExtras?: Record<string, unknown>;
    };

    expect(note.pdfExtras).toBeDefined();
  });

  it("writes a note's /RC back verbatim", async () => {
    const { model, source } = await openFixture();

    const out = await exportModel(model, source);

    expect(text(byNm(out, ACROBAT.noteNm), "RC")).toBe(ACROBAT.richText);
  });

  it("writes a square's /RD back verbatim", async () => {
    const { model, source } = await openFixture();

    const out = await exportModel(model, source);
    const rd = byNm(out, ACROBAT.squareNm).lookup(PDFName.of("RD"));

    expect(rd).toBeInstanceOf(PDFArray);
    expect((rd as PDFArray).asArray().map((n) => (n as PDFNumber).asNumber())).toEqual([
      ...ACROBAT.rectDifferences,
    ]);
  });

  it("writes a free text's /IT back verbatim", async () => {
    const { model, source } = await openFixture();

    const out = await exportModel(model, source);

    expect(byNm(out, ACROBAT.freeTextNm).get(PDFName.of("IT"))).toBe(PDFName.of(ACROBAT.intent));
  });

  it("drops /RD when the square's rect was changed", async () => {
    const { model, source } = await openFixture();
    const resized = updateAnnotation(
      model,
      ACROBAT.squareNm,
      (a) => ({ ...a, rect: [a.rect[0], a.rect[1], a.rect[2] + 40, a.rect[3] + 40] }),
      "2026-11-07T10:00:00.000Z",
    );

    const out = await exportModel(resized, source);

    expect(byNm(out, ACROBAT.squareNm).has(PDFName.of("RD"))).toBe(false);
  });

  it("drops /RC when the note's text was edited", async () => {
    const { model, source } = await openFixture();
    const edited = updateAnnotation(
      model,
      ACROBAT.noteNm,
      (a) => ({ ...a, contents: "Plain new text" }),
      "2026-11-07T10:00:00.000Z",
    );

    const out = await exportModel(edited, source);
    const note = byNm(out, ACROBAT.noteNm);

    expect(text(note, "Contents")).toBe("Plain new text");
    expect(note.has(PDFName.of("RC"))).toBe(false);
  });
});
