import type {
  DocumentModel,
  PdfExportOptions,
  PdfVersion,
  SourceFile,
  SourceRegistry,
} from "../../../src/lib/model/types";
import { makeExportOptions, makeModel, makePage, makeSource } from "../factories";
import {
  buildFormPdf,
  buildSourcePdf,
  everyAnnotation,
  everyWidget,
  fileSource,
  pdfPage,
  TINY_PNG,
} from "./builders";

/** One export to run, e.g. through veraPDF. */
export interface ValidationCase {
  name: string;
  model: DocumentModel;
  sources: SourceRegistry;
  options: PdfExportOptions;
}

const PDFA_VERSIONS: PdfVersion[] = ["PDF/A-1b", "PDF/A-2b", "PDF/A-3b"];

/**
 * Synthetic exports that exercise everything the exporter writes itself: every annotation type,
 * every field type, bookmarks, attachments, image and blank pages, in each PDF/A flavour and in
 * include and flatten mode. Sources use embedded fonts only, so any veraPDF failure is ours.
 *
 * @returns The cases.
 */
export async function validationCases(): Promise<ValidationCase[]> {
  const sourceBytes = await buildSourcePdf({ embeddedText: true, rotations: [0, 90] });
  const form = await buildFormPdf();
  const embeddedPdfA = await buildSourcePdf({
    embeddedText: true,
    sizes: [[200, 200]],
    pdfa: "1B",
  });
  const main = makeSource(sourceBytes);
  const formSource: SourceFile = makeSource(form.bytes, {
    key: "form",
    name: "form.pdf",
    importedIds: form.widgetIds.name,
  });
  const image: SourceFile = { ...fileSource("image", TINY_PNG, "image/png"), kind: "image" };
  const csv = fileSource("csv", new TextEncoder().encode("a,b\n1,2\n"), "text/csv");
  const pdfAttachment = fileSource("embedded.pdf", embeddedPdfA, "application/pdf");
  const sources: SourceRegistry = new Map(
    [main, formSource, image, csv, pdfAttachment].map((s) => [s.key, s]),
  );

  const widgets = everyWidget("page-1");
  const model = makeModel({
    pages: [
      pdfPage("page-1", "main", 0),
      pdfPage("page-2", "main", 1, { baseRotation: 90, rotation: 90 }),
      pdfPage("page-3", "form", 0),
      makePage({
        id: "page-4",
        source: { kind: "image", sourceKey: "image" },
        width: 200,
        height: 200,
      }),
      makePage({ id: "page-5", source: { kind: "blank" }, width: 300, height: 400 }),
    ],
    annotations: [...everyAnnotation("page-1"), ...everyAnnotation("page-3")],
    fields: [
      ...widgets.fields,
      {
        ...widgets.fields[0],
        id: "imported-name",
        pageId: "page-3",
        name: "name",
        rect: [60, 700, 300, 722],
        sourceId: form.widgetIds.name[0],
      },
    ],
    formValues: {
      ...widgets.values,
      name: "Imported value",
      terms: true,
      plan: "pro",
      colors: ["green"],
      country: "AT",
    },
    bookmarks: [
      { id: "bm-1", pageId: "page-1", title: "Start", createdAt: "2026-01-01T10:00:00.000Z" },
      { id: "bm-2", pageId: "page-3", title: "Formular", createdAt: "2026-01-01T10:00:00.000Z" },
    ],
    attachments: [
      {
        id: "att-1",
        name: "data.csv",
        mimeType: "text/csv",
        description: "Raw data",
        relationship: "Data",
        sourceKey: "csv",
        createdAt: "2026-01-01T10:00:00.000Z",
      },
      {
        id: "att-2",
        name: "embedded.pdf",
        mimeType: "application/pdf",
        description: "Embedded PDF",
        relationship: "Supplement",
        sourceKey: "embedded.pdf",
        createdAt: "2026-01-01T10:00:00.000Z",
      },
    ],
  });

  const cases: ValidationCase[] = [];
  for (const version of PDFA_VERSIONS) {
    for (const annotations of ["include", "flatten"] as const) {
      cases.push({
        name: `${version.replace("PDF/A-", "pdfa-")}-${annotations}`,
        model,
        sources,
        options: makeExportOptions({
          version,
          pageIndices: [0, 1, 2, 3, 4],
          annotations,
          flattenForms: annotations === "flatten",
        }),
      });
    }
  }
  return cases;
}
